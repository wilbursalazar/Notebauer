//! Typst built into Notebauer on iOS, which can't launch the `typst` program. Compiles the same
//! job folder in-process: packages from the bundled `packages/` folder (never the network) and
//! Typst's embedded fonts, as the desktop's `--ignore-system-fonts` does. Errors use the CLI's
//! short format so the existing message cleanup works unchanged. Ported from the Swift app's
//! Native/KasterTypst.

use std::collections::HashMap;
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

/// Compiles `main` in `root` to PDF bytes, or returns the error text. Never unwinds.
pub fn compile(root: &Path, main: &str, packages: &Path) -> Result<Vec<u8>, String> {
    catch_unwind(AssertUnwindSafe(|| compile_inner(root, main, packages)))
        .unwrap_or_else(|_| Err("Typst stopped unexpectedly while typesetting this card.".into()))
}

fn compile_inner(root: &Path, main: &str, packages: &Path) -> Result<Vec<u8>, String> {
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
