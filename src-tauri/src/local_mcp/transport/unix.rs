use std::fs::{self, DirBuilder};
use std::io;
use std::os::unix::fs::{DirBuilderExt, MetadataExt};
use std::path::{Path, PathBuf};

use tokio::net::{UnixListener, UnixStream};
use uuid::Uuid;

pub(in crate::local_mcp) type Connection = UnixStream;

pub(in crate::local_mcp) struct Listener {
    socket: UnixListener,
    _dir: Directory,
}

struct Directory(PathBuf);

impl Drop for Directory {
    fn drop(&mut self) {
        let _ = fs::remove_file(self.0.join("ipc"));
        let _ = fs::remove_dir(&self.0);
    }
}

fn directory(endpoint: Uuid) -> PathBuf {
    std::env::temp_dir().join(format!("um-{}", endpoint.simple()))
}

fn current_uid() -> u32 {
    // SAFETY: geteuid has no preconditions.
    unsafe { libc::geteuid() }
}

fn check_directory(path: &Path) -> io::Result<()> {
    let entry = fs::symlink_metadata(path)?;
    if !entry.is_dir() || entry.uid() != current_uid() || entry.mode() & 0o777 != 0o700 {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    Ok(())
}

fn check_peer(stream: &UnixStream) -> io::Result<()> {
    if stream.peer_cred()?.uid() != current_uid() {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    Ok(())
}

impl Listener {
    pub fn bind(endpoint: Uuid) -> io::Result<Self> {
        let path = directory(endpoint);
        DirBuilder::new().mode(0o700).create(&path)?;
        let dir = Directory(path);
        check_directory(&dir.0)?;
        Ok(Self {
            socket: UnixListener::bind(dir.0.join("ipc"))?,
            _dir: dir,
        })
    }

    pub async fn accept(&mut self) -> io::Result<Connection> {
        let (stream, _) = self.socket.accept().await?;
        check_peer(&stream).map_err(|error| {
            if error.kind() == io::ErrorKind::NotConnected {
                io::Error::from(io::ErrorKind::ConnectionAborted)
            } else {
                error
            }
        })?;
        Ok(stream)
    }

    pub fn recycle(&mut self, _connection: Connection) {}
}

pub(in crate::local_mcp) async fn connect(endpoint: Uuid) -> io::Result<UnixStream> {
    let parent = directory(endpoint);
    check_directory(&parent)?;
    let stream = UnixStream::connect(parent.join("ipc")).await?;
    check_peer(&stream)?;
    Ok(stream)
}
