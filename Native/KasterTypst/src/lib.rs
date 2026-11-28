//! Typst built into Notebauer. iPad apps can't launch programs, so Notebauer can't run the `typst`
//! program there as it does on the Mac; this library compiles the same job in-process instead:
//! `main.typ` in a job folder, packages from Notebauer's bundled `packages/` folder (never the
//! network), and Typst's own embedded fonts (as the Mac's `--ignore-system-fonts` does).
//!
//! C interface (see include/kaster_typst.h):
//!   kaster_typst_compile(root, main, packages, &pdf, &pdf_len, &message) -> 0 on success
//!   kaster_typst_free_bytes(pdf, pdf_len); kaster_typst_free_string(message)
//! Errors use the Typst CLI's short format ("card-0.md:3:5: error: unknown variable") so Notebauer's
//! existing message cleanup works unchanged.

use std::collections::HashMap;
use std::ffi::{c_char, CStr, CString};
use std::fs;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use chrono::{Datelike, Local, Utc};
use typst::diag::{FileError, FileResult, PackageError, Severity, SourceDiagnostic};
use typst::foundations::{Bytes, Datetime, Duration};
use typst::syntax::{DiagSpanKind, FileId, RootedPath, Source, VirtualPath, VirtualRoot};
use typst::text::{Font, FontBook};
use typst::utils::LazyHash;
use typst::{Library, LibraryExt, World};
use typst_kit::fonts::FontStore;
use typst_layout::PagedDocument;

/// The standard library and fonts, built once and shared by every compile.
struct Shared {
    library: LazyHash<Library>,
    fonts: FontStore,
}

fn shared() -> &'static Shared {
    static SHARED: OnceLock<Shared> = OnceLock::new();
    SHARED.get_or_init(|| {
        let mut fonts = FontStore::new();
        fonts.extend(typst_kit::fonts::embedded());
        Shared { library: LazyHash::new(Library::default()), fonts }
    })
}

struct NotebauerWorld {
    root: PathBuf,
    packages: PathBuf,
    main: FileId,
    shared: &'static Shared,
    sources: Mutex<HashMap<FileId, Source>>,
}

impl NotebauerWorld {
    fn new(root: &Path, main: &str, packages: &Path) -> Result<Self, String> {
        let vpath = VirtualPath::new(main).map_err(|_| format!("Invalid main file: {main}"))?;
        Ok(Self {
            root: root.to_path_buf(),
            packages: packages.to_path_buf(),
            main: RootedPath::new(VirtualRoot::Project, vpath).intern(),
            shared: shared(),
            sources: Mutex::new(HashMap::new()),
        })
    }

    /// Where a file lives: the job folder, or `packages/<namespace>/<name>/<version>/`.
    fn path(&self, id: FileId) -> FileResult<PathBuf> {
        let rooted = id.get();
        let base = match rooted.root() {
            VirtualRoot::Project => self.root.clone(),
            VirtualRoot::Package(spec) => {
                let dir = self.packages.join(spec.namespace.as_str()).join(spec.name.as_str()).join(spec.version.to_string());
                if !dir.is_dir() {
                    return Err(FileError::Package(PackageError::NotFound(spec.clone())));
                }
                dir
            }
        };
        rooted.vpath().realize(&base).map_err(FileError::Realize)
    }

    fn read(&self, id: FileId) -> FileResult<Vec<u8>> {
        let path = self.path(id)?;
        if path.is_dir() {
            return Err(FileError::IsDirectory);
        }
        fs::read(&path).map_err(|error| FileError::from_io(error, &path))
    }

    /// "card-0.md:3:5: error: message", as `typst compile --diagnostic-format short` prints.
    fn describe(&self, diagnostic: &SourceDiagnostic) -> String {
        let severity = match diagnostic.severity {
            Severity::Error => "error",
            Severity::Warning => "warning",
        };
        let place = match diagnostic.span.get() {
            DiagSpanKind::Detached => None,
            DiagSpanKind::Number { id, .. } | DiagSpanKind::Range { id, .. } => {
                let range = typst::WorldExt::range(self, diagnostic.span);
                let source = self.source(id).ok();
                let name = id.get().vpath().get_without_slash().to_string();
                match (range, source) {
                    (Some(range), Some(source)) => {
                        let (line, column) = source.lines().byte_to_line_column(range.start).unwrap_or((0, 0));
                        Some(format!("{name}:{}:{}", line + 1, column + 1))
                    }
                    _ => Some(name),
                }
            }
        };
        match place {
            Some(place) => format!("{place}: {severity}: {}", diagnostic.message),
            None => format!("{severity}: {}", diagnostic.message),
        }
    }
}

impl World for NotebauerWorld {
    fn library(&self) -> &LazyHash<Library> {
        &self.shared.library
    }

    fn book(&self) -> &LazyHash<FontBook> {
        self.shared.fonts.book()
    }

    fn main(&self) -> FileId {
        self.main
    }

    fn source(&self, id: FileId) -> FileResult<Source> {
        if let Some(source) = self.sources.lock().unwrap().get(&id) {
            return Ok(source.clone());
        }
        let text = String::from_utf8(self.read(id)?).map_err(|_| FileError::InvalidUtf8)?;
        let source = Source::new(id, text);
        self.sources.lock().unwrap().insert(id, source.clone());
        Ok(source)
    }

    fn file(&self, id: FileId) -> FileResult<Bytes> {
        self.read(id).map(Bytes::new)
    }

    fn font(&self, index: usize) -> Option<Font> {
        self.shared.fonts.font(index)
    }

    fn today(&self, offset: Option<Duration>) -> Option<Datetime> {
        let now = match offset {
            None => Local::now().naive_local(),
            Some(offset) => (Utc::now() + chrono::Duration::seconds(offset.seconds() as i64)).naive_utc(),
        };
        Datetime::from_ymd(now.year(), now.month().try_into().ok()?, now.day().try_into().ok()?)
    }
}

/// Compiles `main` in `root` to PDF bytes, or returns the error text.
pub fn compile(root: &Path, main: &str, packages: &Path) -> Result<Vec<u8>, String> {
    let world = NotebauerWorld::new(root, main, packages)?;
    let result = typst::compile::<PagedDocument>(&world);
    let outcome = match result.output {
        Ok(document) => typst_pdf::pdf(&document, &typst_pdf::PdfOptions::default())
            .map_err(|errors| errors.iter().map(|e| world.describe(e)).collect::<Vec<_>>().join("\n")),
        Err(errors) => Err(errors.iter().map(|e| world.describe(e)).collect::<Vec<_>>().join("\n")),
    };
    // Keep Typst's memoization cache from growing without bound across many previews.
    comemo::evict(10);
    outcome
}

unsafe fn string(pointer: *const c_char) -> Option<String> {
    if pointer.is_null() {
        return None;
    }
    CStr::from_ptr(pointer).to_str().ok().map(str::to_owned)
}

/// Compiles a job. On success returns 0 and sets `*pdf`/`*pdf_len` (free with
/// `kaster_typst_free_bytes`); otherwise returns non-zero and sets `*message` (free with
/// `kaster_typst_free_string`). Never unwinds into the caller.
#[no_mangle]
pub unsafe extern "C" fn kaster_typst_compile(
    root: *const c_char,
    main: *const c_char,
    packages: *const c_char,
    pdf: *mut *mut u8,
    pdf_len: *mut usize,
    message: *mut *mut c_char,
) -> i32 {
    if !pdf.is_null() { *pdf = std::ptr::null_mut(); }
    if !pdf_len.is_null() { *pdf_len = 0; }
    if !message.is_null() { *message = std::ptr::null_mut(); }
    let (Some(root), Some(main), Some(packages)) = (string(root), string(main), string(packages)) else {
        return set_message(message, "Invalid arguments.".into(), 2);
    };
    let outcome = catch_unwind(AssertUnwindSafe(|| compile(Path::new(&root), &main, Path::new(&packages))));
    match outcome {
        Ok(Ok(bytes)) => {
            let mut boxed = bytes.into_boxed_slice();
            if !pdf_len.is_null() { *pdf_len = boxed.len(); }
            if !pdf.is_null() { *pdf = boxed.as_mut_ptr(); }
            std::mem::forget(boxed);
            0
        }
        Ok(Err(text)) => set_message(message, text, 1),
        Err(_) => set_message(message, "Typst stopped unexpectedly while typesetting this card.".into(), 3),
    }
}

unsafe fn set_message(message: *mut *mut c_char, text: String, code: i32) -> i32 {
    if !message.is_null() {
        *message = CString::new(text.replace('\0', " ")).map(CString::into_raw).unwrap_or(std::ptr::null_mut());
    }
    code
}

#[no_mangle]
pub unsafe extern "C" fn kaster_typst_free_bytes(pointer: *mut u8, length: usize) {
    if !pointer.is_null() {
        drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(pointer, length)));
    }
}

#[no_mangle]
pub unsafe extern "C" fn kaster_typst_free_string(pointer: *mut c_char) {
    if !pointer.is_null() {
        drop(CString::from_raw(pointer));
    }
}
