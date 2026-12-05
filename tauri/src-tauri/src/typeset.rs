pub use crate::typeset_images::AssetRoot;
use crate::paper::{DocumentPaper, ManuscriptPaper};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use regex::{Captures, Regex};
use sha2::{Digest, Sha256};
use std::{
    borrow::Cow,
    collections::VecDeque,
    env, fs,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc, LazyLock, Mutex,
    },
    thread,
    time::{Duration, Instant},
};

const LAYOUT: &str = include_str!("../../../electron/typst-layout.typ");
const PLOT: &str = include_str!("dark-plot.typ");
static HEADER: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?s)^(?:\u{feff})?---[ \t]*\r?\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)")
        .unwrap()
});
static INLINE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\\.|\x60+[^\x60\n]*\x60+|(!?)\[\[([^\]\n]+)\]\]|==([^=\n]+)==|!\[([^\]\n]*)\]\((<[^>\n]+>|[^)\s]+)\)").unwrap()
});
static PREVIEW_INLINE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(r#"{}|(\[[^\]\n]+\]\([ \t]*)(<[^>\n]+>|[^<>()\s]+)([ \t]*(?:"[^"\n]*"|'[^'\n]*')?[ \t]*\))"#, INLINE.as_str())).unwrap()
});
static FENCE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^ {0,3}(\x60{3,}|~{3,})(.*)$").unwrap());
static DRAWING: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s)<!--raw-typst\n(.*?)-->").unwrap());
static CARD_ID: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?m)^card_id:[ \t]*(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^#'"/\r\n]+(?:/[A-Za-z0-9]+)*))[ \t]*(?:#[^\r\n]*)?$"#).unwrap()
});

pub fn portrait_from(text: &str, fallback: bool) -> bool {
    HEADER
        .find(text)
        .and_then(|header| {
            header
                .as_str()
                .lines()
                .find_map(|line| line.strip_prefix("orientation:"))
        })
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map_or(fallback, |value| {
            value
                .trim_matches(['\'', '"'])
                .eq_ignore_ascii_case("portrait")
        })
}

fn preview_url(kind: &str, target: &str) -> String {
    format!(
        "cardify-preview://{kind}/{}",
        URL_SAFE_NO_PAD.encode(target)
    )
}

fn prepare(
    text: &str,
    id: &str,
    interactive: bool,
    links: &[notebauer_vault::SubjectLink],
    mut image: impl FnMut(&str) -> Option<String>,
) -> (String, Option<String>) {
    let end = HEADER.find(text).map(|header| header.end()).unwrap_or(0);
    let number = CARD_ID
        .captures(&text[..end])
        .and_then(|m| (1..=3).find_map(|i| m.get(i)))
        .map(|n| n.as_str().trim().to_owned())
        .or_else(|| {
            let filename = id.rsplit(['/', '\\']).next().unwrap_or(id);
            let stem = filename.rsplit_once('.').map_or(filename, |(stem, _)| stem);
            notebauer_vault::legacy_filename_id(stem).map(str::to_owned)
        });
    let source = text[end..]
        .trim_start_matches(['\r', '\n'])
        .replace("\r\n", "\n");
    let mut fence: Option<(char, usize)> = None;
    let inline = if interactive {
        &*PREVIEW_INLINE
    } else {
        &*INLINE
    };
    let markdown = source
        .split('\n')
        .map(|line| {
            if let Some(marker) = FENCE.captures(line) {
                let run = &marker[1];
                let character = run.as_bytes()[0] as char;
                match fence {
                    None => fence = Some((character, run.len())),
                    Some((kind, length))
                        if character == kind
                            && run.len() >= length
                            && marker[2].trim().is_empty() =>
                    {
                        fence = None
                    }
                    _ => {}
                }
                return line.to_owned();
            }
            if fence.is_some() || line.starts_with("    ") || line.starts_with('\t') {
                return line.to_owned();
            }
            inline
                .replace_all(line, |m: &Captures| {
                    if let Some(wiki) = m.get(2).filter(|_| &m[1] != "!") {
                        let raw = wiki.as_str();
                        let destination = raw.split('|').next().unwrap_or(raw);
                        let (path, fragment) = destination.split_once('#').unwrap_or((destination, ""));
                        let subject_link = links.iter().find(|link| link.destination == destination.trim());
                        let label = if let Some((_, alias)) = raw.split_once('|') {
                            alias.to_owned()
                        } else {
                            let name = path.rsplit('/').next().unwrap_or(path);
                            let name = if name.to_ascii_lowercase().ends_with(".md") {
                                &name[..name.len() - 3]
                            } else {
                                name
                            };
                            let name = subject_link.and_then(|link| link.title.as_deref()).unwrap_or(name);
                            if fragment.is_empty() {
                                name.to_owned()
                            } else {
                                format!("{name}#{fragment}")
                            }
                        };
                        let label = label.replace('[', "\\[").replace(']', "\\]");
                        let mut rendered = if interactive {
                            format!("[{label}]({})", preview_url("wiki", destination))
                        } else {
                            label
                        };
                        if let Some(number) = subject_link.and_then(|link| link.number.as_deref().filter(|number|
                            !link.label.to_ascii_lowercase().contains(&number.to_ascii_lowercase()))) {
                            rendered.push_str(&format!(" <kn>({number})</kn>"));
                        }
                        rendered
                    } else if let Some(highlight) = m.get(3) {
                        format!("<mark>{}</mark>", highlight.as_str())
                    } else if let Some(alt) = m.get(4) {
                        match image(&m[5]) {
                            Some(path) => format!("![{}]({path})", alt.as_str()),
                            None if alt.as_str().is_empty() => String::new(),
                            None => format!("*[{}]*", alt.as_str()),
                        }
                    } else if let Some(destination) = m.get(7).filter(|_| interactive) {
                        let destination = destination.as_str();
                        let destination = destination
                            .strip_prefix('<')
                            .and_then(|raw| raw.strip_suffix('>'))
                            .unwrap_or(destination);
                        format!("{}{}{}", &m[6], preview_url("url", destination), &m[8])
                    } else {
                        m[0].to_owned()
                    }
                })
                .into_owned()
        })
        .collect::<Vec<_>>()
        .join("\n");
    (markdown, number)
}

fn drawings(markdown: &str) -> (Cow<'_, str>, bool) {
    if !markdown.contains("```typst") && !markdown.contains("~~~typst") {
        return (
            Cow::Borrowed(markdown),
            markdown.contains("<!--raw-typst\n"),
        );
    }
    let mut active: Option<(&str, Option<(usize, usize)>)> = None;
    let mut result = String::new();
    let mut offset = 0;
    let mut last = 0;
    for line in markdown.split_inclusive('\n') {
        let start = offset;
        offset += line.len();
        let plain = line.trim_end_matches('\n');
        let Some(marker) = FENCE.captures(plain) else {
            continue;
        };
        let run = marker.get(1).unwrap().as_str();
        let suffix = marker.get(2).unwrap().as_str();
        if let Some((open, drawing)) = active {
            if run.starts_with(open) && suffix.trim_matches([' ', '\t']).is_empty() {
                if let Some((header, content)) =
                    drawing.filter(|_| run == open && plain.starts_with(run))
                {
                    result.push_str(&markdown[last..header]);
                    result.push_str("<!--raw-typst\n");
                    result.push_str(&markdown[content..start].replace("-->", "--\u{2060}>"));
                    result.push_str("-->");
                    last = start + plain.len();
                }
                active = None;
            }
        } else {
            let is_drawing = run.len() == 3
                && plain.starts_with(run)
                && suffix.trim_end_matches([' ', '\t']) == "typst";
            active = Some((run, is_drawing.then_some((start, offset))));
        }
    }
    if last == 0 {
        return (
            Cow::Borrowed(markdown),
            markdown.contains("<!--raw-typst\n"),
        );
    }
    result.push_str(&markdown[last..]);
    (Cow::Owned(result), true)
}

fn graphics_options(job: &Path, graphics: bool, color: bool) -> Result<String, String> {
    if !graphics {
        return Ok("#let graphics = (:)".into());
    }
    let plot = if color {
        r#"#import "@preview/cetz-plot:0.1.4": plot, chart"#.to_owned()
    } else {
        fs::write(job.join("kplot.typ"), PLOT).map_err(|error| error.to_string())?;
        "#import \"kplot.typ\" as plot\n#import \"@preview/cetz-plot:0.1.4\": chart".into()
    };
    Ok(format!(
        r#"#import "@preview/cetz:0.5.2"
{plot}
#import "@preview/fletcher:0.6.0" as fletcher: diagram, node, edge
#let graphics = (cetz: cetz, plot: plot, chart: chart, fletcher: fletcher, diagram: diagram, node: node, edge: edge)"#
    ))
}

fn run_job(command: &mut Command, diagnostics: &Path) -> Result<(), String> {
    let io = |error: std::io::Error| error.to_string();
    let mut process = command
        .stdout(Stdio::null())
        .stderr(fs::File::create(diagnostics).map_err(io)?)
        .spawn()
        .map_err(io)?;
    let deadline = Instant::now() + Duration::from_secs(20);
    loop {
        if let Some(status) = process.try_wait().map_err(io)? {
            if status.success() {
                return Ok(());
            }
            let details = fs::read_to_string(diagnostics).unwrap_or_default();
            return Err(if details.trim().is_empty() {
                status.to_string()
            } else {
                details
            });
        }
        if Instant::now() >= deadline {
            let _ = process.kill();
            let _ = process.wait();
            return Err("Typesetting timed out.".into());
        }
        thread::sleep(Duration::from_millis(5));
    }
}

#[cfg(target_os = "macos")]
fn gray_pdf(job: &Path) -> Result<Vec<u8>, String> {
    use std::{ffi::CString, os::unix::ffi::OsStrExt, sync::Mutex};
    extern "C" {
        fn notebauer_gray_pdf(
            input: *const std::ffi::c_char,
            output: *const std::ffi::c_char,
        ) -> bool;
    }
    static GRAY_TONE: Mutex<()> = Mutex::new(());
    let source = CString::new(job.join("card.pdf").as_os_str().as_bytes())
        .map_err(|error| error.to_string())?;
    let path = job.join("gray.pdf");
    let destination =
        CString::new(path.as_os_str().as_bytes()).map_err(|error| error.to_string())?;
    {
        let _guard = GRAY_TONE.lock().map_err(|error| error.to_string())?;
        if !unsafe { notebauer_gray_pdf(source.as_ptr(), destination.as_ptr()) } {
            return Err("Could not convert this drawing to black-only ink.".into());
        }
    }
    fs::read(path).map_err(|error| error.to_string())
}

#[cfg(target_os = "ios")]
fn gray_pdf(job: &Path) -> Result<Vec<u8>, String> {
    // No Ghostscript on iOS: the drawing keeps its colours.
    fs::read(job.join("card.pdf")).map_err(|error| error.to_string())
}

#[cfg(not(any(target_os = "macos", target_os = "ios")))]
fn gray_pdf(job: &Path) -> Result<Vec<u8>, String> {
    let executable = env::var_os("NOTEBAUER_GS").unwrap_or_else(|| {
        if cfg!(windows) {
            "gswin64c.exe".into()
        } else {
            "gs".into()
        }
    });
    let mut command = Command::new(executable);
    command.current_dir(job).env_remove("GS_OPTIONS").args([
        "-dSAFER",
        "-dBATCH",
        "-dNOPAUSE",
        "-dQUIET",
        // Ghostscript 10.0's newer interpreter can mis-encode ligatures in pdfwrite.
        "-dNEWPDF=false",
        "-sDEVICE=pdfwrite",
        "-sColorConversionStrategy=Gray",
        "-dProcessColorModel=/DeviceGray",
        "-dAutoRotatePages=/None",
        "-sOutputFile=gray.pdf",
        "card.pdf",
    ]);
    run_job(&mut command, &job.join("gray-diagnostics.txt")).map_err(|error| {
        format!("Could not convert the drawing to black-only ink. Ghostscript is required: {error}")
    })?;
    fs::read(job.join("gray.pdf")).map_err(|error| error.to_string())
}

struct Job(PathBuf);
impl Job {
    fn create_in(parent: &Path) -> std::io::Result<Self> {
        static ID: AtomicUsize = AtomicUsize::new(0);
        loop {
            let path = parent.join(format!(
                ".notebauer-typeset-{}-{}",
                std::process::id(),
                ID.fetch_add(1, Ordering::Relaxed)
            ));
            let mut builder = fs::DirBuilder::new();
            #[cfg(unix)]
            std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
            match builder.create(&path) {
                Ok(()) => return Ok(Self(path)),
                Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
                Err(error) => return Err(error),
            }
        }
    }
}
impl Drop for Job {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

pub fn save_output(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path.parent().ok_or("Choose a folder for the export.")?;
    let job = Job::create_in(parent).map_err(|error| error.to_string())?;
    let temporary = job.0.join("export");
    fs::write(&temporary, bytes).map_err(|error| error.to_string())?;
    fs::rename(temporary, path).map_err(|error| error.to_string())
}

#[derive(Clone, Copy, serde::Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct CardLayout {
    margin: u8,
    dot_grid: bool,
    justify: bool,
    hyphenate: bool,
    theme_header: ThemeHeader,
    link_numbers: bool,
}

#[derive(Clone, Copy, Default, PartialEq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
enum ThemeHeader {
    Off,
    #[default]
    Left,
    Right,
}

impl Default for CardLayout {
    fn default() -> Self {
        Self {
            margin: 3,
            dot_grid: false,
            justify: true,
            hyphenate: false,
            theme_header: ThemeHeader::default(),
            link_numbers: true,
        }
    }
}

impl CardLayout {
    fn margin_points(self) -> u32 {
        match self.margin {
            2 => 18,
            4 => 36,
            _ => 27,
        }
    }
}

enum PageLayout {
    Card { portrait: bool, font_size: u8 },
    Document { paper: Option<(f64, f64)> },
    Manuscript(ManuscriptPaper),
}

#[derive(Clone, Copy, Default)]
pub struct PreviewOptions {
    pub document: bool,
    pub interactive: bool,
    pub manuscript_paper: Option<ManuscriptPaper>,
}

pub fn render(
    text: &str,
    id: &str,
    portrait: bool,
    font_size: u8,
    color: bool,
    assets: Option<AssetRoot>,
    layout: CardLayout,
    paper: Option<DocumentPaper>,
) -> Result<Vec<u8>, String> {
    let page = paper.map_or(
        PageLayout::Card {
            portrait,
            font_size,
        },
        |paper| match paper {
            DocumentPaper::Printer(size) => PageLayout::Document { paper: Some(size) },
            DocumentPaper::Manuscript(size) => PageLayout::Manuscript(size),
        },
    );
    render_cards([(id, text, assets)], page, color, layout, None)
}

pub fn render_group<'a>(
    cards: impl IntoIterator<Item = (&'a str, &'a str, Option<AssetRoot>)>,
    portrait: bool,
    font_size: u8,
    color: bool,
    layout: CardLayout,
) -> Result<Vec<u8>, String> {
    render_cards(
        cards,
        PageLayout::Card {
            portrait,
            font_size,
        },
        color,
        layout,
        None,
    )
}

pub fn render_preview(
    text: &str,
    id: &str,
    portrait: bool,
    font_size: u8,
    color: bool,
    assets: Option<AssetRoot>,
    layout: CardLayout,
    preview: PreviewOptions,
) -> Result<Vec<u8>, String> {
    let page = if let Some(paper) = preview.manuscript_paper {
        PageLayout::Manuscript(paper)
    } else if preview.document {
        PageLayout::Document { paper: None }
    } else {
        PageLayout::Card {
            portrait,
            font_size,
        }
    };
    render_cards([(id, text, assets)], page, color, layout, Some(preview))
}

#[cfg(target_os = "ios")]
fn typst_paths() -> (PathBuf, Option<PathBuf>) {
    // Tauri puts iOS resources in the app bundle's assets folder.
    let bundle = env::current_exe().ok().and_then(|exe| exe.parent().map(Path::to_path_buf));
    let packages = bundle.and_then(|bundle| {
        ["assets/typst/packages", "typst/packages"].iter().map(|part| bundle.join(part)).find(|path| path.is_dir())
    });
    (PathBuf::new(), packages)
}

#[cfg(not(target_os = "ios"))]
fn typst_paths() -> (PathBuf, Option<PathBuf>) {
    let bundled = env::current_exe().ok().and_then(|executable| {
        let resources = executable.parent()?.parent()?.join("Resources/typst");
        (resources.join("typst").is_file() && resources.join("packages").is_dir())
            .then_some(resources)
    });
    let native = bundled
        .as_deref()
        .unwrap_or_else(|| Path::new("/Applications/Notebauer.app/Contents/Resources/typst"));
    let packages = env::var_os("NOTEBAUER_TYPST_PACKAGES")
        .map(PathBuf::from)
        .or_else(|| {
            let path = native.join("packages");
            path.is_dir().then_some(path)
        });
    let binary = env::var_os("NOTEBAUER_TYPST")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            let path = native.join("typst");
            if path.is_file() {
                path
            } else {
                "typst".into()
            }
        });
    (binary, packages)
}

pub fn render_web_snapshot(snapshot: &impl serde::Serialize) -> Result<Vec<u8>, String> {
    let (binary, packages) = typst_paths();
    let job = Job::create_in(&env::temp_dir()).map_err(|error| error.to_string())?;
    let source = serde_json::to_vec(snapshot).map_err(|error| error.to_string())?;
    fs::write(job.0.join("snapshot.json"), source).map_err(|error| error.to_string())?;
    fs::write(job.0.join("main.typ"), include_str!("web-snapshot.typ"))
        .map_err(|error| error.to_string())?;
    compile(&job.0, &binary, packages.as_deref().unwrap_or(&job.0), false)
}

fn render_cards<'a>(
    cards: impl IntoIterator<Item = (&'a str, &'a str, Option<AssetRoot>)>,
    page: PageLayout,
    color: bool,
    layout: CardLayout,
    preview: Option<PreviewOptions>,
) -> Result<Vec<u8>, String> {
    let (binary, packages) = typst_paths();
    let packages = packages
        .ok_or("The Typst package directory is unavailable. Set NOTEBAUER_TYPST_PACKAGES.")?;
    let io = |error: std::io::Error| error.to_string();
    let job = Job::create_in(&env::temp_dir()).map_err(io)?;
    let theme_header = match &page {
        PageLayout::Card { .. } => layout.theme_header,
        PageLayout::Document { .. } | PageLayout::Manuscript(_) => ThemeHeader::Off,
    };
    let manuscript = matches!(page, PageLayout::Manuscript(_));
    let (page, font_size, text_width, background) = match page {
        PageLayout::Card {
            portrait,
            font_size,
        } => {
            let (width, height) = if portrait { (3, 5) } else { (5, 3) };
            let margin = layout.margin_points();
            let inset = 2 * margin;
            let background = if layout.dot_grid {
                format!("place(top + left, dx: {margin}pt, dy: {margin}pt, rect(width: 100% - {inset}pt, height: 100% - {inset}pt, stroke: none, fill: tiling(size: (12pt, 12pt), place(dx: 2.55pt, dy: 2.55pt, circle(radius: 0.45pt, fill: cmyk(0%, 0%, 0%, 28%))))))")
            } else {
                "none".into()
            };
            (
                format!("width: {width}in, height: {height}in, margin: {margin}pt"),
                font_size.clamp(6, 36),
                f64::from(width * 72 - inset),
                background,
            )
        }
        PageLayout::Document { paper } => {
            let (dimensions, width) = match paper {
                Some((width, height)) => (format!("width: {width}pt, height: {height}pt"), width),
                None => ("width: 5.5in, height: auto".into(), 396.0),
            };
            (
                format!("{dimensions}, margin: (x: 0.45in, y: 0.4in)"),
                11,
                width - 64.8,
                "none".into(),
            )
        }
        PageLayout::Manuscript(paper) => {
            let (width, height) = paper.size();
            (format!(r#"width: {width}pt, height: {height}pt, margin: 1in, numbering: "1""#), 12, width - 144.0, "none".into())
        }
    };
    let flow = if manuscript {
        "justify: false, leading: 0.8em, spacing: 1em,"
    } else if layout.justify {
        "justify: true, justification-limits: (spacing: (min: 80%, max: 150%), tracking: (min: -0.012em, max: 0.025em))"
    } else {
        "justify: false,"
    };
    let hyphenate = !manuscript && layout.hyphenate;
    let accent = if color {
        r##"rgb("#6b40c2")"##
    } else {
        "cmyk(0%, 0%, 0%, 100%)"
    };
    let marker = if color {
        r##"rgb("#fff3a0")"##
    } else {
        "cmyk(0%, 0%, 0%, 18%)"
    };
    let mut config = format!(
        r#"
#let card-page = ({page})
#let card-background = {background}
#let card-size = {font_size}pt
#let card-flow = ({flow})
#let card-hyphenate = {hyphenate}
#let accent = {accent}
#let marker = {marker}
"#
    );
    let mut ids = Vec::new();
    let mut graphics = false;
    for (index, (id, text, assets)) in cards.into_iter().enumerate() {
        let mut images = 0;
        let mut links = assets.as_ref().map_or(Ok(Vec::new()), |assets| assets.index_links(text))?;
        if !layout.link_numbers {
            for link in &mut links { link.number = None; }
        }
        let theme = if theme_header == ThemeHeader::Off {
            None
        } else {
            let body = HEADER.find(text).map_or(0, |header| header.end());
            let normalized = text[body..].replace("\r\n", "\n");
            notebauer_vault::take_theme(&normalized)
                .map(|(name, markdown)| (name.to_owned(), text[..body].to_owned() + &markdown))
        };
        let (markdown, number) = prepare(
            theme.as_ref().map_or(text, |(_, markdown)| markdown),
            id,
            preview.is_some_and(|options| options.interactive),
            &links,
            |location| {
                let staged = crate::typeset_images::stage(
                    assets.as_ref()?,
                    location,
                    &job.0,
                    index,
                    images,
                    color,
                )?;
                images += 1;
                Some(staged)
            },
        );
        let (mut markdown, mut has_drawing) = drawings(&markdown);
        if preview.is_some() && has_drawing {
            let mut needs_graphics = false;
            let mut drawing_index = 0;
            let prepared = DRAWING.replace_all(&markdown, |capture: &Captures<'_>| {
                let name = format!("notebauer-drawing-{index}-{drawing_index}.pdf");
                drawing_index += 1;
                if let Ok(pdf) = preview_drawing(&capture[1], &config, text_width, color, &binary, &packages) {
                    if fs::write(job.0.join(&name), pdf.as_slice()).is_ok() {
                        return format!("<!--raw-typst\n#block(width: 100%, move(dx: -24pt, image(\"{name}\", width: 100% + 48pt)))\n-->");
                    }
                }
                needs_graphics = true;
                capture[0].to_owned()
            });
            markdown = Cow::Owned(prepared.into_owned());
            has_drawing = needs_graphics;
        }
        graphics |= has_drawing;
        fs::write(job.0.join(format!("card-{index}.md")), markdown.as_bytes()).map_err(io)?;
        ids.push(serde_json::json!({
            "id": if manuscript { None } else { number },
            "theme": theme.as_ref().map(|(name, _)| name),
            "themeRight": theme_header == ThemeHeader::Right,
        }));
    }
    config.push_str(&graphics_options(&job.0, graphics, color)?);
    if ids.is_empty() {
        return Err("There are no cards to print.".into());
    }
    fs::write(job.0.join("main.typ"), LAYOUT).map_err(io)?;
    fs::write(job.0.join("layout-options.typ"), config).map_err(io)?;
    fs::write(
        job.0.join("ids.json"),
        serde_json::to_vec(&ids).map_err(|error| error.to_string())?,
    )
    .map_err(io)?;
    compile(&job.0, &binary, &packages, graphics && !color)
}

#[cfg(target_os = "ios")]
fn compile(job: &Path, _binary: &Path, packages: &Path, gray: bool) -> Result<Vec<u8>, String> {
    let pdf = crate::typst_embedded::compile(job, "main.typ", packages)?;
    if gray {
        fs::write(job.join("card.pdf"), &pdf).map_err(|error| error.to_string())?;
        return gray_pdf(job);
    }
    Ok(pdf)
}

#[cfg(not(target_os = "ios"))]
fn compile(job: &Path, binary: &Path, packages: &Path, gray: bool) -> Result<Vec<u8>, String> {
    let diagnostics = job.join("diagnostics.txt");
    let mut command = Command::new(binary);
    command
        .current_dir(job)
        .env_remove("TYPST_FONT_PATHS")
        .args(["compile", "--root", "."])
        .arg("--package-path")
        .arg(packages)
        .arg("--package-cache-path")
        .arg(packages)
        .args([
            "--ignore-system-fonts",
            "--diagnostic-format",
            "short",
            "main.typ",
            "card.pdf",
        ]);
    run_job(&mut command, &diagnostics)?;
    if gray {
        gray_pdf(job)
    } else {
        fs::read(job.join("card.pdf")).map_err(|error| error.to_string())
    }
}

struct CachedDrawing {
    key: [u8; 32],
    pdf: Arc<Vec<u8>>,
}

static DRAWING_CACHE: Mutex<VecDeque<CachedDrawing>> = Mutex::new(VecDeque::new());

fn preview_drawing(
    code: &str,
    config: &str,
    text_width: f64,
    color: bool,
    binary: &Path,
    packages: &Path,
) -> Result<Arc<Vec<u8>>, String> {
    const CACHE_BYTES: usize = 24 * 1024 * 1024;
    let mut hash = Sha256::new();
    for part in [
        code.as_bytes(),
        config.as_bytes(),
        binary.as_os_str().as_encoded_bytes(),
        packages.as_os_str().as_encoded_bytes(),
    ] {
        hash.update(part.len().to_le_bytes());
        hash.update(part);
    }
    let key = hash.finalize().into();
    {
        let mut cache = DRAWING_CACHE.lock().unwrap();
        if let Some(index) = cache.iter().position(|drawing| drawing.key == key) {
            let drawing = cache.remove(index).unwrap();
            let pdf = Arc::clone(&drawing.pdf);
            cache.push_back(drawing);
            return Ok(pdf);
        }
    }
    let io = |error: std::io::Error| error.to_string();
    let job = Job::create_in(&env::temp_dir()).map_err(io)?;
    let graphics = graphics_options(&job.0, true, color)?;
    fs::write(
        job.0.join("layout-options.typ"),
        format!("{config}{graphics}"),
    )
    .map_err(io)?;
    fs::write(job.0.join("ids.json"), "[]").map_err(io)?;
    fs::write(job.0.join("drawing.typ"), code).map_err(io)?;
    // Keep the card's text width and leave room for marks extending into its margins.
    let drawing_width = text_width + 48.0;
    let source = format!(
        "{LAYOUT}\n#set page(width: {drawing_width}pt, height: auto, margin: (x: 24pt, y: 1.5pt), background: none, fill: none)\n#eval(read(\"drawing.typ\"), mode: \"markup\", scope: kscope)\n"
    );
    fs::write(job.0.join("main.typ"), source).map_err(io)?;
    let pdf = Arc::new(compile(&job.0, binary, packages, !color)?);
    if pdf.len() <= CACHE_BYTES {
        let mut cache = DRAWING_CACHE.lock().unwrap();
        if !cache.iter().any(|drawing| drawing.key == key) {
            cache.push_back(CachedDrawing {
                key,
                pdf: Arc::clone(&pdf),
            });
            while cache.len() > 64
                || cache.iter().map(|entry| entry.pdf.len()).sum::<usize>() > CACHE_BYTES
            {
                cache.pop_front();
            }
        }
    }
    Ok(pdf)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_only_complete_typst_drawing_fences() {
        let fenced =
            "# Card\n\n```typst\n#rect(fill: red)\n```\n\n~~~typst\n#circle(fill: blue)\n~~~";
        let (prepared, graphics) = drawings(fenced);
        assert!(graphics);
        assert!(prepared.contains("<!--raw-typst\n#rect(fill: red)\n-->"));
        assert!(prepared.contains("<!--raw-typst\n#circle(fill: blue)\n-->"));
        let literal = "````md\n```typst\nsample\n```\n````\n\n```typst\nunclosed";
        assert_eq!(drawings(literal), (Cow::Borrowed(literal), false));
    }

    #[test]
    fn batch_orientation_uses_the_card_override_before_the_preference() {
        assert!(portrait_from(
            "---\norientation: 'Portrait'\n---\n# Card",
            false
        ));
        assert!(!portrait_from(
            "---\norientation: landscape\n---\n# Card",
            true
        ));
        assert!(portrait_from("# Card\nOrientation is not set.", true));
        assert!(!portrait_from("# Card\norientation: portrait", false));
    }

    #[test]
    fn prepares_note_ids_and_leaves_literal_wiki_links_in_code() {
        let (source, id) = prepare(
            "---\ncard_id: '2/4'\n...\n# Heading\n[[Zettel/Note|Label]] and ==ink==\n`[[literal]]`",
            "Research/Note.md",
            false,
            &[],
            |_| None,
        );
        assert_eq!(
            source,
            "# Heading\nLabel and <mark>ink</mark>\n`[[literal]]`"
        );
        assert_eq!(id.as_deref(), Some("2/4"));
    }

    #[test]
    fn numbered_links_keep_the_heading_and_render_the_number_outside_the_link() {
        let destination = "Zettel/02-12-26-0935-Source#Evidence";
        let link = notebauer_vault::SubjectLink {
            destination: destination.into(),
            label: "02-12-26-0935-Source#Evidence".into(),
            target: Some("Zettel/02-12-26-0935-Source.md".into()),
            title: Some("Source".into()),
            number: Some("02-12-26-0935".into()),
        };
        let markdown = format!("[[{destination}|Evidence]]");
        let (source, id) = prepare(
            &markdown, "Zettel/02-12-26-0945-Notebook.md", true,
            &[notebauer_vault::SubjectLink { label: "Evidence".into(), ..link }], |_| None,
        );
        assert_eq!(id.as_deref(), Some("02-12-26-0945"));
        assert_eq!(source, format!("[Evidence]({}) <kn>(02-12-26-0935)</kn>", preview_url("wiki", destination)));
    }

    #[test]
    fn stages_images_and_preserves_literal_examples() {
        let (source, _) = prepare(
            "![Local](<path space.png>) ![Missing](bad.png) `![Literal](code.png)`",
            "Card.md",
            false,
            &[],
            |location| (location == "<path space.png>").then(|| "image-0-0.png".into()),
        );
        assert_eq!(
            source,
            "![Local](image-0-0.png) *[Missing]* `![Literal](code.png)`"
        );
    }

    #[test]
    fn encodes_preview_actions_without_adding_them_to_saved_or_printed_cards() {
        let text =
            "[[Quick/Café#Heading|Open card]] [PDF](<../Book Notes.pdf#page=2>) `[[example]]`";
        let (preview, _) = prepare(text, "Quick/Index.md", true, &[], |_| None);
        let wiki = preview_url("wiki", "Quick/Café#Heading");
        let pdf = preview_url("url", "../Book Notes.pdf#page=2");
        assert_eq!(
            preview,
            format!("[Open card]({wiki}) [PDF]({pdf}) `[[example]]`")
        );
        let (paper, _) = prepare(text, "Quick/Index.md", false, &[], |_| None);
        assert_eq!(
            paper,
            "Open card [PDF](<../Book Notes.pdf#page=2>) `[[example]]`"
        );
    }

    #[test]
    #[ignore = "requires the native Typst resources and a reference fixture"]
    fn render_reference_fixture() {
        let fixture = PathBuf::from(env::var_os("NOTEBAUER_REFERENCE_CARD").unwrap());
        let destination = PathBuf::from(env::var_os("NOTEBAUER_TEST_PDF").unwrap());
        let text = fs::read_to_string(&fixture).unwrap();
        let pdf = render(
            &text,
            fixture.file_name().unwrap().to_str().unwrap(),
            env::var_os("NOTEBAUER_TEST_PORTRAIT").is_some(),
            8,
            false,
            None,
            CardLayout::default(),
            None,
        )
        .unwrap();
        fs::write(destination, pdf).unwrap();
    }

    #[test]
    #[ignore = "requires native Typst resources and an output folder"]
    fn render_manuscript_fixtures() {
        let destination = PathBuf::from(env::var_os("NOTEBAUER_TEST_MANUSCRIPTS").unwrap());
        let text = "# Manuscript sample\n\nA cited passage.[^1]\n\n[^1]: A source reference.\n";
        let id = "Workspaces/Exposition/Example.md";
        for (name, paper) in [("letter", ManuscriptPaper::Letter), ("a4", ManuscriptPaper::A4)] {
            let layout = CardLayout::default();
            let preview = PreviewOptions { document: true, manuscript_paper: Some(paper), ..Default::default() };
            let bytes = render_preview(text, id, false, 8, false, None, layout, preview).unwrap();
            fs::write(destination.join(format!("{name}-preview.pdf")), bytes).unwrap();
            let bytes = render(text, id, false, 8, false, None, layout, Some(DocumentPaper::Manuscript(paper))).unwrap();
            fs::write(destination.join(format!("{name}-export.pdf")), bytes).unwrap();
        }
    }

    #[test]
    #[ignore = "requires the native Typst executable and packages"]
    fn preview_reuses_drawings_and_separates_layout_settings() {
        let drawing = "```typst\n#rect(width: 20pt, height: 6pt, fill: red)\n```";
        let count = || DRAWING_CACHE.lock().unwrap().len();
        let initial = count();
        let layout = CardLayout::default();
        let preview = PreviewOptions::default();
        render_preview(drawing, "test.md", false, 9, true, None, layout, preview).unwrap();
        assert_eq!(count(), initial + 1);
        let edit = format!("Edited text\n\n{drawing}");
        render_preview(&edit, "test.md", false, 9, true, None, layout, preview).unwrap();
        assert_eq!(count(), initial + 1);
        render(&edit, "test.md", true, 9, true, None, layout, None).unwrap();
        assert_eq!(count(), initial + 1);
        render_preview(&edit, "test.md", true, 9, true, None, layout, preview).unwrap();
        render_preview(&edit, "test.md", false, 10, true, None, layout, preview).unwrap();
        render_preview(&edit, "test.md", false, 9, false, None, layout, preview).unwrap();
        let wide = CardLayout {
            margin: 4,
            ..layout
        };
        render_preview(&edit, "test.md", false, 9, true, None, wide, preview).unwrap();
        assert_eq!(count(), initial + 5);

        let document = PreviewOptions {
            document: true,
            ..preview
        };
        render_preview(&edit, "test.md", false, 9, true, None, layout, document).unwrap();
        assert_eq!(count(), initial + 6);

        let needs_card = "```typst\n#context assert(page.width == 5in)\n```";
        render_preview(needs_card, "test.md", false, 9, true, None, layout, preview).unwrap();
        assert_eq!(count(), initial + 6);
    }
}
