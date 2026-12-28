use zeroize::Zeroizing;

#[cfg(debug_assertions)]
const SERVICE: &str = "ultra-rss-reader-raindrop-dev";
#[cfg(not(debug_assertions))]
const SERVICE: &str = "ultra-rss-reader-raindrop";

fn entry() -> keyring::Result<keyring::Entry> {
    keyring::Entry::new(SERVICE, "personal-token")
}

pub(crate) fn read() -> Result<Option<Zeroizing<String>>, ()> {
    match entry().and_then(|entry| entry.get_password()) {
        Ok(token) => Ok(Some(Zeroizing::new(token))),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(_) => Err(()),
    }
}

pub(crate) fn write(token: &str) -> Result<(), ()> {
    entry()
        .and_then(|entry| entry.set_password(token))
        .map_err(|_| ())
}

pub(crate) fn remove() -> Result<(), ()> {
    match entry().and_then(|entry| entry.delete_credential()) {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err(()),
    }
}
