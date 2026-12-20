use std::fs::{self, DirBuilder, File, Metadata, OpenOptions};
use std::io::{self, Read};
use std::os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};

use zeroize::Zeroizing;

use super::super::dev_store_file::write_owner_only_file;
use super::Failure;

const DIRECTORY: &str = "mcp-preview-pairing";
const FILE: &str = "pairing.json";
const MAX_BYTES: u64 = 1024;

#[derive(Clone)]
pub(crate) struct PairingDirectory(PathBuf);

impl PairingDirectory {
    pub(super) fn for_app(app_data: &Path) -> Self {
        Self(app_data.join(DIRECTORY))
    }

    pub(super) fn from_client_path(path: &Path) -> Option<Self> {
        (path.is_absolute() && path.file_name().is_some_and(|name| name == DIRECTORY))
            .then(|| Self(path.to_path_buf()))
    }

    pub(super) fn as_path(&self) -> &Path {
        &self.0
    }

    fn checked_directory(&self) -> io::Result<()> {
        let metadata = fs::symlink_metadata(&self.0)?;
        if metadata.is_dir() && private_owner(&metadata, 0o700) {
            Ok(())
        } else {
            Err(io::ErrorKind::PermissionDenied.into())
        }
    }

    fn checked_file(&self) -> io::Result<File> {
        self.checked_directory()?;
        let file = OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
            .open(self.0.join(FILE))?;
        let metadata = file.metadata()?;
        if metadata.is_file()
            && private_owner(&metadata, 0o600)
            && metadata.nlink() == 1
            && metadata.len() <= MAX_BYTES
        {
            Ok(file)
        } else {
            Err(io::ErrorKind::PermissionDenied.into())
        }
    }

    pub(super) fn write(&self, bytes: &[u8]) -> Result<(), Failure> {
        match DirBuilder::new().mode(0o700).create(&self.0) {
            Ok(()) => {}
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
            Err(_) => return Err(Failure::Unavailable),
        }
        self.checked_directory().map_err(|_| Failure::Unavailable)?;
        match self.checked_file() {
            Ok(_) => {}
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(_) => return Err(Failure::Unavailable),
        }
        write_owner_only_file(&self.0.join(FILE), bytes).map_err(|_| Failure::Unavailable)
    }

    pub(super) fn read(&self) -> Result<Zeroizing<Vec<u8>>, Failure> {
        let file = self.checked_file().map_err(|error| match error.kind() {
            io::ErrorKind::NotFound => Failure::AppNotRunning,
            _ => Failure::PairingUnavailable,
        })?;
        let mut bytes = Zeroizing::new(Vec::new());
        file.take(MAX_BYTES + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| Failure::PairingUnavailable)?;
        if bytes.len() as u64 > MAX_BYTES {
            return Err(Failure::PairingUnavailable);
        }
        Ok(bytes)
    }

    pub(super) fn revoke(&self) {
        if self.checked_file().is_ok() {
            let _ = fs::remove_file(self.0.join(FILE));
        }
    }
}

fn private_owner(metadata: &Metadata, mode: u32) -> bool {
    // SAFETY: geteuid has no preconditions.
    let uid = unsafe { libc::geteuid() };
    metadata.uid() == uid && metadata.mode() & 0o777 == mode
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::{symlink, PermissionsExt};

    #[test]
    fn rejects_a_readable_directory_or_symlinked_pairing_file() {
        let profile = tempfile::tempdir().unwrap();
        let pairing = PairingDirectory::for_app(profile.path());
        pairing.write(b"test fixture").unwrap();
        let file = pairing.as_path().join(FILE);
        assert_eq!(fs::metadata(&file).unwrap().mode() & 0o777, 0o600);

        fs::set_permissions(pairing.as_path(), fs::Permissions::from_mode(0o755)).unwrap();
        assert!(matches!(pairing.read(), Err(Failure::PairingUnavailable)));
        assert_eq!(pairing.write(b"new fixture"), Err(Failure::Unavailable));
        fs::set_permissions(pairing.as_path(), fs::Permissions::from_mode(0o700)).unwrap();

        let decoy = profile.path().join("unrelated");
        fs::rename(&file, &decoy).unwrap();
        symlink(&decoy, &file).unwrap();
        assert!(matches!(pairing.read(), Err(Failure::PairingUnavailable)));
        assert_eq!(pairing.write(b"new fixture"), Err(Failure::Unavailable));
        pairing.revoke();
        assert_eq!(fs::read(&decoy).unwrap(), b"test fixture");
        assert!(fs::symlink_metadata(&file).unwrap().is_symlink());
    }
}
