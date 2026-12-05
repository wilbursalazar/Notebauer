const US_LETTER: (f64, f64) = (612.0, 792.0);

#[derive(Clone, Copy, Default, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ManuscriptPaper {
    #[default]
    Letter,
    A4,
}

impl ManuscriptPaper {
    pub fn size(self) -> (f64, f64) {
        match self {
            Self::Letter => US_LETTER,
            Self::A4 => (210.0 * 72.0 / 25.4, 297.0 * 72.0 / 25.4),
        }
    }
}

pub enum DocumentPaper {
    Printer((f64, f64)),
    Manuscript(ManuscriptPaper),
}

pub fn manuscript_for(id: &str, requested: Option<ManuscriptPaper>) -> Option<ManuscriptPaper> {
    requested.or_else(|| notebauer_vault::is_manuscript_folder(id).then(ManuscriptPaper::default))
}

pub async fn for_output(app: &tauri::AppHandle, document: Option<bool>, id: &str, requested: Option<ManuscriptPaper>) -> Option<DocumentPaper> {
    if let Some(paper) = manuscript_for(id, requested) {
        return Some(DocumentPaper::Manuscript(paper));
    }
    if document.unwrap_or_default() { Some(DocumentPaper::Printer(default_size(app).await)) } else { None }
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
async fn default_size(app: &tauri::AppHandle) -> (f64, f64) {
    extern "C" {
        fn notebauer_default_paper(width: *mut f64, height: *mut f64);
    }
    let (send, receive) = tokio::sync::oneshot::channel();
    if app
        .run_on_main_thread(move || {
            let (mut width, mut height) = (0.0_f64, 0.0_f64);
            unsafe { notebauer_default_paper(&mut width, &mut height) };
            let paper = if width.is_finite() && height.is_finite() && width.min(height) > 64.8 {
                (width.min(height), width.max(height))
            } else {
                US_LETTER
            };
            let _ = send.send(paper);
        })
        .is_err()
    {
        return US_LETTER;
    }
    receive.await.unwrap_or(US_LETTER)
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
async fn default_size(_: &tauri::AppHandle) -> (f64, f64) {
    US_LETTER
}
