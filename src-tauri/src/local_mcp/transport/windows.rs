use std::io;
use std::mem::{replace, size_of};
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::ptr::{null_mut, NonNull};

use tokio::net::windows::named_pipe::{
    ClientOptions, NamedPipeClient, NamedPipeServer, ServerOptions,
};
use uuid::Uuid;
use windows_sys::Win32::Foundation::{LocalFree, ERROR_PIPE_BUSY};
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
            .max_instances(2)
            .create_with_security_attributes_raw(
                address,
                (&mut security as *mut SECURITY_ATTRIBUTES).cast(),
            )
    }
}

pub(in crate::local_mcp) struct Listener {
    next: NamedPipeServer,
    address: String,
    sid: String,
}

impl Listener {
    pub fn bind(endpoint: Uuid) -> io::Result<Self> {
        let address = pipe_name(endpoint);
        let sid = user_sid()?;
        let next = create_pipe(&address, &sid, true)?;
        Ok(Self { next, address, sid })
    }

    pub async fn accept(&mut self) -> io::Result<NamedPipeServer> {
        self.next.connect().await?;
        let pending = create_pipe(&self.address, &self.sid, false)?;
        Ok(replace(&mut self.next, pending))
    }
}

pub(in crate::local_mcp) async fn connect(endpoint: Uuid) -> io::Result<NamedPipeClient> {
    let address = pipe_name(endpoint);
    loop {
        match ClientOptions::new()
            .security_qos_flags(SECURITY_IDENTIFICATION)
            .open(&address)
        {
            Err(error) if error.raw_os_error() == Some(ERROR_PIPE_BUSY as i32) => {
                tokio::time::sleep(std::time::Duration::from_millis(25)).await;
            }
            result => return result,
        }
    }
}
