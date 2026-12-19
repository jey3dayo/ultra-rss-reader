use std::io;
use std::mem::size_of;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::ptr::{null_mut, NonNull};

use futures::future::select_all;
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

fn create_pipe(address: &str, sid: &str, first: bool) -> io::Result<NamedPipeServer> {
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
            .first_pipe_instance(first)
            .reject_remote_clients(true)
            .max_instances(super::MAX_CONNECTIONS)
            .create_with_security_attributes_raw(
                address,
                (&mut security as *mut SECURITY_ATTRIBUTES).cast(),
            )
    }
}

pub(in crate::local_mcp) type Connection = NamedPipeServer;

pub(in crate::local_mcp) struct Listener {
    idle: Vec<Connection>,
}

impl Listener {
    pub fn bind(endpoint: Uuid) -> io::Result<Self> {
        let address = pipe_name(endpoint);
        let sid = user_sid()?;
        let idle = (0..super::MAX_CONNECTIONS)
            .map(|index| create_pipe(&address, &sid, index == 0))
            .collect::<io::Result<_>>()?;
        Ok(Self { idle })
    }

    pub async fn accept(&mut self) -> io::Result<Connection> {
        if self.idle.is_empty() {
            return Err(io::ErrorKind::WouldBlock.into());
        }
        let (result, index, _) = select_all(
            self.idle
                .iter()
                .map(|connection| Box::pin(connection.connect())),
        )
        .await;
        match result {
            Ok(()) => Ok(self.idle.swap_remove(index)),
            Err(error)
                if error.raw_os_error().is_some_and(|code| {
                    code == ERROR_NO_DATA as i32 || code == ERROR_PIPE_NOT_CONNECTED as i32
                }) =>
            {
                let _ = self.idle[index].disconnect();
                Err(io::ErrorKind::ConnectionAborted.into())
            }
            Err(error) => Err(error),
        }
    }

    pub fn recycle(&mut self, connection: Connection) {
        // Reuse instances because closed handles may count against the pipe limit
        // until Windows finishes draining I/O.
        let _ = connection.disconnect();
        self.idle.push(connection);
    }
}

const PIPE_RETRY_DELAY: std::time::Duration = std::time::Duration::from_millis(25);

fn open_pipe(address: &str) -> io::Result<NamedPipeClient> {
    ClientOptions::new()
        .security_qos_flags(SECURITY_IDENTIFICATION)
        .open(address)
}

pub(in crate::local_mcp) async fn connect(endpoint: Uuid) -> io::Result<NamedPipeClient> {
    let address = pipe_name(endpoint);
    let deadline = tokio::time::Instant::now() + crate::local_mcp::protocol::TIMEOUT;
    loop {
        match open_pipe(&address) {
            Err(error) if error.raw_os_error() == Some(ERROR_PIPE_BUSY as i32) => {
                if tokio::time::Instant::now() >= deadline {
                    return Err(io::ErrorKind::TimedOut.into());
                }
                tokio::time::sleep(PIPE_RETRY_DELAY).await;
            }
            result => return result,
        }
    }
}

#[cfg(test)]
pub(in crate::local_mcp) async fn assert_endpoint_closed(
    key: &crate::local_mcp::protocol::Credential,
    request: crate::local_mcp::protocol::Request,
) {
    use crate::local_mcp::protocol::{self, TIMEOUT};
    use tokio::time::{interval, timeout_at, Instant};
    use windows_sys::Win32::Foundation::ERROR_FILE_NOT_FOUND;

    let address = pipe_name(key.endpoint);
    let deadline = Instant::now() + TIMEOUT;
    let mut probe = interval(PIPE_RETRY_DELAY);
    let mut request = Some(request);
    timeout_at(deadline, async {
        loop {
            probe.tick().await;
            // Cancelled overlapped connects can retain the handle until IOCP delivers completion.
            match open_pipe(&address) {
                Err(error) if error.raw_os_error() == Some(ERROR_FILE_NOT_FOUND as i32) => break,
                Err(error) if error.raw_os_error() == Some(ERROR_PIPE_BUSY as i32) => {}
                Ok(mut peer) => {
                    if let Some(request) = request.take() {
                        assert!(
                            protocol::call_until(&mut peer, key, request, deadline)
                                .await
                                .is_err(),
                            "a stopped listener must not return an authenticated reply",
                        );
                    }
                }
                Err(error) => panic!("unexpected error probing the closed pipe: {error}"),
            }
        }
    })
    .await
    .expect("the closed listener's Windows pipe must disappear");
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
