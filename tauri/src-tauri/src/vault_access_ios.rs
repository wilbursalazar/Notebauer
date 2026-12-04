use std::{ffi::{c_char, CStr, OsStr}, os::unix::ffi::OsStrExt, path::{Path, PathBuf}};
use tokio::sync::oneshot;

type Reply = Result<Option<ScopedFolder>, String>;

extern "C" {
    fn notebauer_ios_request_vault(
        choose: bool,
        token: usize,
        reply: extern "C" fn(usize, *const c_char, *const c_char),
    );
    fn notebauer_ios_finish_vault(accept: bool);
}

pub struct ScopedFolder {
    path: PathBuf,
    accepted: bool,
}

impl ScopedFolder {
    pub fn path(&self) -> &Path { &self.path }
    pub fn accept(mut self) { self.accepted = true; }
}

impl Drop for ScopedFolder {
    fn drop(&mut self) {
        // The picker retains one pending scope until this result commits or rolls it back.
        unsafe { notebauer_ios_finish_vault(self.accepted) };
    }
}

extern "C" fn reply(token: usize, path: *const c_char, error: *const c_char) {
    // UIKit delivers one reply. Copy its temporary strings while the callback is running.
    let sender = unsafe { Box::from_raw(token as *mut oneshot::Sender<Reply>) };
    let result = if !error.is_null() {
        Err(unsafe { CStr::from_ptr(error) }.to_string_lossy().into_owned())
    } else if !path.is_null() {
        let path = unsafe { CStr::from_ptr(path) }.to_bytes();
        Ok(Some(ScopedFolder { path: PathBuf::from(OsStr::from_bytes(path)), accepted: false }))
    } else {
        Ok(None)
    };
    let _ = sender.send(result);
}

pub async fn folder(choose: bool) -> Reply {
    let (send, receive) = oneshot::channel();
    let token = Box::into_raw(Box::new(send)) as usize;
    unsafe { notebauer_ios_request_vault(choose, token, reply) };
    receive.await.map_err(|_| "Opening the vault was interrupted.".to_owned())?
}
