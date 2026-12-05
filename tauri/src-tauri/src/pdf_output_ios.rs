use std::ffi::{c_char, CStr, CString};
use tokio::sync::oneshot;

type Outcome = Result<bool, String>;
type Callback = extern "C" fn(usize, bool, *const c_char);

extern "C" {
    fn notebauer_ios_preview_pdf(bytes: *const u8, length: usize, title: *const c_char, token: usize, reply: Callback);
    fn notebauer_ios_export_file(bytes: *const u8, length: usize, name: *const c_char, token: usize, reply: Callback);
    fn notebauer_ios_share(bytes: *const u8, length: usize, name: *const c_char, token: usize, reply: Callback);
    fn notebauer_ios_print_pdf(bytes: *const u8, length: usize, color: bool, token: usize, reply: Callback);
}

extern "C" fn complete(token: usize, completed: bool, error: *const c_char) {
    let send = unsafe { Box::from_raw(token as *mut oneshot::Sender<Outcome>) };
    let result = if error.is_null() {
        Ok(completed)
    } else {
        Err(unsafe { CStr::from_ptr(error) }.to_string_lossy().into_owned())
    };
    let _ = send.send(result);
}

async fn present(start: impl FnOnce(usize, Callback)) -> Outcome {
    let (send, receive) = oneshot::channel();
    start(Box::into_raw(Box::new(send)) as usize, complete);
    receive.await.map_err(|_| "The iOS operation was interrupted.".to_owned())?
}

pub async fn preview(pdf: &[u8], title: &str) -> Outcome {
    let title = CString::new(title.replace('\0', "")).map_err(|_| "The PDF title is invalid.")?;
    present(|token, reply| unsafe { notebauer_ios_preview_pdf(pdf.as_ptr(), pdf.len(), title.as_ptr(), token, reply) }).await
}

pub async fn export(data: &[u8], name: &str) -> Outcome {
    let name = CString::new(name).map_err(|_| "The export filename is invalid.")?;
    present(|token, reply| unsafe { notebauer_ios_export_file(data.as_ptr(), data.len(), name.as_ptr(), token, reply) }).await
}

pub async fn share(data: &[u8], name: Option<&str>) -> Outcome {
    let name = name.map(CString::new).transpose().map_err(|_| "The share filename is invalid.")?;
    present(|token, reply| {
        let filename = name.as_ref().map_or(std::ptr::null(), |value| value.as_ptr());
        unsafe { notebauer_ios_share(data.as_ptr(), data.len(), filename, token, reply) }
    }).await
}

pub async fn print(pdf: &[u8], color: bool) -> Outcome {
    present(|token, reply| unsafe { notebauer_ios_print_pdf(pdf.as_ptr(), pdf.len(), color, token, reply) }).await
}
