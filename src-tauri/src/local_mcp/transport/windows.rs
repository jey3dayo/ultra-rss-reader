use std::io;
use std::mem::size_of;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::pin::Pin;
use std::ptr::{null_mut, NonNull};
use std::task::{Context, Poll};

use tokio::io::{AsyncRead, AsyncWrite, ReadBuf};
use tokio::net::windows::named_pipe::{
    ClientOptions, NamedPipeClient, NamedPipeServer, ServerOptions,
};
use uuid::Uuid;
use windows_sys::Win32::Foundation::{
    LocalFree, ERROR_NO_DATA, ERROR_PIPE_BUSY, ERROR_PIPE_NOT_CONNECTED,
};
use windows_sys::Win32::Security::Authorization::{
    ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
};
use windows_sys::Win32::Security::{
    GetTokenInformation, TokenUser, SECURITY_ATTRIBUTES, TOKEN_QUERY, TOKEN_USER,
};
use windows_sys::Win32::Storage::FileSystem::SECURITY_IDENTIFICATION;
use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

fn pipe_name(endpoint: Uuid) -> String {
    format!(r"\\.\pipe\urr-mcp-{}", endpoint.simple())
}

struct LocalAllocation<T>(NonNull<T>);

impl<T> Drop for LocalAllocation<T> {
    fn drop(&mut self) {
        // SAFETY: The Win32 security API transferred this LocalAlloc allocation to us.
        unsafe { LocalFree(self.0.as_ptr().cast()) };
    }
}

fn user_sid() -> io::Result<String> {
    let mut handle = null_mut();
    // SAFETY: The process pseudo-handle and out pointer are valid; ownership of the
    // newly opened token handle is transferred to OwnedHandle on success.
    let token = unsafe {
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut handle) == 0 {
            return Err(io::Error::last_os_error());
        }
        OwnedHandle::from_raw_handle(handle)
    };
    let mut length = 0;
    // SAFETY: A null buffer with length zero asks Win32 for the required size.
    unsafe {
        GetTokenInformation(token.as_raw_handle(), TokenUser, null_mut(), 0, &mut length);
    }
    if length < size_of::<TOKEN_USER>() as u32 {
        return Err(io::Error::last_os_error());
    }

    let mut storage = vec![0_usize; (length as usize).div_ceil(size_of::<usize>())];
    let mut sid = null_mut();
    // SAFETY: storage is written by Win32 and aligned for TOKEN_USER. TOKEN_USER
    // and its SID remain within storage through the conversion. The returned SID
    // text is a LocalAlloc-owned, NUL-terminated UTF-16 string.
    unsafe {
        if GetTokenInformation(
            token.as_raw_handle(),
            TokenUser,
            storage.as_mut_ptr().cast(),
            length,
            &mut length,
        ) == 0
        {
            return Err(io::Error::last_os_error());
        }
        let user = &*storage.as_ptr().cast::<TOKEN_USER>();
        if ConvertSidToStringSidW(user.User.Sid, &mut sid) == 0 {
            return Err(io::Error::last_os_error());
        }
        let sid = LocalAllocation(NonNull::new(sid).ok_or_else(io::Error::last_os_error)?);
        let ptr = sid.0.as_ptr();
        let mut len = 0;
        while *ptr.add(len) != 0 {
            len += 1;
        }
        String::from_utf16(std::slice::from_raw_parts(ptr, len))
            .map_err(|_| io::ErrorKind::InvalidData.into())
    }
}

fn create_pipe(address: &str, sid: &str) -> io::Result<NamedPipeServer> {
    let sddl = format!("D:P(A;;GA;;;{sid})")
        .encode_utf16()
        .chain(Some(0))
        .collect::<Vec<_>>();
    let mut descriptor = null_mut();
    // SAFETY: The input is NUL-terminated UTF-16. The descriptor is allocated
    // by Win32 and kept alive while CreateNamedPipeW copies the attributes.
    unsafe {
        if ConvertStringSecurityDescriptorToSecurityDescriptorW(
            sddl.as_ptr(),
            SDDL_REVISION_1,
            &mut descriptor,
            null_mut(),
        ) == 0
        {
            return Err(io::Error::last_os_error());
        }
        let descriptor =
            LocalAllocation(NonNull::new(descriptor).ok_or_else(io::Error::last_os_error)?);
        let mut security = SECURITY_ATTRIBUTES {
            nLength: size_of::<SECURITY_ATTRIBUTES>() as u32,
            lpSecurityDescriptor: descriptor.0.as_ptr(),
            bInheritHandle: 0,
        };
        ServerOptions::new()
            .first_pipe_instance(true)
            .reject_remote_clients(true)
            .max_instances(1)
            .create_with_security_attributes_raw(
                address,
                (&mut security as *mut SECURITY_ATTRIBUTES).cast(),
            )
    }
}

pub(in crate::local_mcp) struct Listener(NamedPipeServer);

impl Listener {
    pub fn bind(endpoint: Uuid) -> io::Result<Self> {
        let server = create_pipe(&pipe_name(endpoint), &user_sid()?)?;
        Ok(Self(server))
    }

    pub async fn accept(&mut self) -> io::Result<Connection<'_>> {
        match self.0.connect().await {
            Ok(()) => Ok(Connection(&mut self.0)),
            Err(error)
                if error.raw_os_error().is_some_and(|code| {
                    code == ERROR_NO_DATA as i32 || code == ERROR_PIPE_NOT_CONNECTED as i32
                }) =>
            {
                let _ = self.0.disconnect();
                Err(io::ErrorKind::ConnectionAborted.into())
            }
            Err(error) => Err(error),
        }
    }
}

pub(in crate::local_mcp) struct Connection<'a>(&'a mut NamedPipeServer);

impl Drop for Connection<'_> {
    fn drop(&mut self) {
        // Reuse the same instance; a recently closed handle can still count
        // against a Windows pipe's instance limit until its I/O is drained.
        let _ = self.0.disconnect();
    }
}

impl AsyncRead for Connection<'_> {
    fn poll_read(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        Pin::new(&mut *self.0).poll_read(cx, buf)
    }
}

impl AsyncWrite for Connection<'_> {
    fn poll_write(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &[u8],
    ) -> Poll<io::Result<usize>> {
        Pin::new(&mut *self.0).poll_write(cx, buf)
    }

    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut *self.0).poll_flush(cx)
    }

    fn poll_shutdown(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut *self.0).poll_shutdown(cx)
    }
}

pub(in crate::local_mcp) async fn connect(endpoint: Uuid) -> io::Result<NamedPipeClient> {
    let address = pipe_name(endpoint);
    let deadline = tokio::time::Instant::now() + crate::local_mcp::protocol::TIMEOUT;
    loop {
        match ClientOptions::new()
            .security_qos_flags(SECURITY_IDENTIFICATION)
            .open(&address)
        {
            Err(error) if error.raw_os_error() == Some(ERROR_PIPE_BUSY as i32) => {
                if tokio::time::Instant::now() >= deadline {
                    return Err(io::ErrorKind::TimedOut.into());
                }
                tokio::time::sleep(std::time::Duration::from_millis(25)).await;
            }
            result => return result,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows_sys::Win32::Security::Authorization::{
        ConvertStringSidToSidW, GetSecurityInfo, SE_KERNEL_OBJECT,
    };
    use windows_sys::Win32::Security::{
        EqualSid, GetAce, ACCESS_ALLOWED_ACE, DACL_SECURITY_INFORMATION,
    };

    #[tokio::test]
    async fn actual_pipe_dacl_contains_only_the_current_token_user() {
        let endpoint = Uuid::new_v4();
        let _listener = Listener::bind(endpoint).unwrap();
        let peer = connect(endpoint).await.unwrap();
        let expected = user_sid()
            .unwrap()
            .encode_utf16()
            .chain(Some(0))
            .collect::<Vec<_>>();
        let mut expected_sid = null_mut();
        let mut descriptor = null_mut();
        let mut acl = null_mut();
        // SAFETY: The input is a NUL-terminated SID, the handle is valid, and
        // the returned ACL and ACE live within the owned security descriptor.
        unsafe {
            assert_ne!(
                ConvertStringSidToSidW(expected.as_ptr(), &mut expected_sid),
                0
            );
            let expected_sid = LocalAllocation(NonNull::new(expected_sid).unwrap());
            assert_eq!(
                GetSecurityInfo(
                    peer.as_raw_handle(),
                    SE_KERNEL_OBJECT,
                    DACL_SECURITY_INFORMATION,
                    null_mut(),
                    null_mut(),
                    &mut acl,
                    null_mut(),
                    &mut descriptor,
                ),
                0
            );
            let _descriptor = LocalAllocation(NonNull::new(descriptor).unwrap());
            assert!(!acl.is_null());
            assert_eq!((*acl).AceCount, 1);
            let mut ace = null_mut();
            assert_ne!(GetAce(acl, 0, &mut ace), 0);
            assert!(!ace.is_null());
            let allowed = &*ace.cast::<ACCESS_ALLOWED_ACE>();
            const ACCESS_ALLOWED_ACE_TYPE: u8 = 0;
            assert_eq!(allowed.Header.AceType, ACCESS_ALLOWED_ACE_TYPE);
            let sid = std::ptr::addr_of!(allowed.SidStart).cast_mut().cast();
            assert_ne!(EqualSid(expected_sid.0.as_ptr(), sid), 0);
        }
    }
}
