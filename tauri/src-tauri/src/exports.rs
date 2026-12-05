use std::{io::{Cursor, Write}, path::Path};

#[derive(Clone, Copy)]
pub struct Format(pub &'static str, pub &'static str);

pub const PDF: Format = Format("PDF", "pdf");

#[derive(serde::Deserialize)]
#[serde(tag = "format", content = "content", rename_all = "lowercase")]
pub enum ExpositionFile {
    Markdown(String),
    Text(String),
    Html(String),
    Rtf(String),
    Docx(WordParts),
}

#[derive(serde::Deserialize)]
pub struct WordParts {
    document: String,
    relationships: String,
}

const CONTENT_TYPES: &str = r#"<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>"#;
const ROOT_RELS: &str = r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#;
const STYLES: &str = r#"<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/><w:sz w:val="20"/></w:rPr></w:style>
"#;

impl ExpositionFile {
    pub fn encode(self) -> Result<(Format, Vec<u8>), String> {
        Ok(match self {
            Self::Markdown(text) => (Format("Markdown", "md"), text.into_bytes()),
            Self::Text(text) => (Format("Plain Text", "txt"), text.into_bytes()),
            Self::Html(text) => (Format("HTML", "html"), text.into_bytes()),
            Self::Rtf(text) => (Format("Rich Text", "rtf"), text.into_bytes()),
            Self::Docx(word) => (Format("Word Document", "docx"), word_package(word).map_err(|error| error.to_string())?),
        })
    }
}

fn word_package(word: WordParts) -> zip::result::ZipResult<Vec<u8>> {
    let mut styles = STYLES.to_owned();
    for level in 1..=6 {
        let outline = level - 1;
        let size = match level { 1 => 32, 2 => 28, _ => 24 };
        styles.push_str(&format!(r#"<w:style w:type="paragraph" w:styleId="Heading{level}"><w:name w:val="heading {level}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="240" w:after="100"/><w:outlineLvl w:val="{outline}"/></w:pPr><w:rPr><w:b/><w:sz w:val="{size}"/></w:rPr></w:style>"#));
    }
    styles.push_str("</w:styles>");
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    for (name, content) in [
        ("[Content_Types].xml", CONTENT_TYPES),
        ("_rels/.rels", ROOT_RELS),
        ("word/document.xml", word.document.as_str()),
        ("word/styles.xml", styles.as_str()),
        ("word/_rels/document.xml.rels", word.relationships.as_str()),
    ] {
        zip.start_file(name, options)?;
        zip.write_all(content.as_bytes())?;
    }
    Ok(zip.finish()?.into_inner())
}

pub fn filename(title: &str, extension: &str) -> String {
    let stem: String = title.chars().map(|ch| {
        if ch.is_control() || "<>:\"/\\|?*".contains(ch) { ' ' } else { ch }
    }).take(80).collect();
    let stem = stem.trim_matches(|ch: char| ch == '.' || ch.is_whitespace());
    let stem = if stem.is_empty() { "Untitled" } else { stem };
    let first = stem.split('.').next().unwrap_or(stem).to_ascii_uppercase();
    let reserved = matches!(first.as_str(), "CON" | "PRN" | "AUX" | "NUL") ||
        ["COM", "LPT"].iter().any(|prefix| first.strip_prefix(*prefix).is_some_and(|suffix| matches!(suffix, "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9")));
    format!("{}{stem}.{extension}", if reserved { "_" } else { "" })
}

pub fn title_from_id(id: &str) -> &str {
    let leaf = id.rsplit(['/', '\\']).next().unwrap_or(id);
    Path::new(leaf).file_stem().and_then(|stem| stem.to_str()).unwrap_or("Untitled")
}

pub async fn save(app: &tauri::AppHandle, title: &str, format: Format, bytes: Vec<u8>) -> Result<bool, String> {
    let Format(label, extension) = format;
    let name = filename(title, extension);
    #[cfg(desktop)]
    {
        use tauri_plugin_dialog::DialogExt;
        let picker = app.dialog().file().set_title(&format!("Export {label}"))
            .set_file_name(&name).add_filter(label, &[extension]);
        tauri::async_runtime::spawn_blocking(move || {
            let Some(path) = picker.blocking_save_file() else { return Ok(false); };
            let path = path.into_path().map_err(|error| error.to_string())?;
            crate::typeset::save_output(&path, &bytes)?;
            Ok(true)
        }).await.map_err(|error| error.to_string())?
    }
    #[cfg(target_os = "ios")]
    {
        let _ = (app, label);
        crate::pdf_output_ios::export(&bytes, &name).await
    }
    #[cfg(all(mobile, not(target_os = "ios")))]
    {
        let _ = (app, label, name, bytes);
        Err("Export is available on desktop and iOS.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exports_keep_unicode_but_remove_path_and_windows_device_names() {
        assert_eq!(filename("José: Notes", "html"), "José  Notes.html");
        assert_eq!(filename("CON", "txt"), "_CON.txt");
        assert_eq!(filename("../", "md"), "Untitled.md");
    }

    #[test]
    fn word_export_packages_document_and_relationships() {
        use std::io::Read;
        let fixture = WordParts { document: "<test/>".into(), relationships: "<relationships/>".into() };
        let bytes = word_package(fixture).unwrap();
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut document = String::new();
        archive.by_name("word/document.xml").unwrap().read_to_string(&mut document).unwrap();
        assert_eq!(document, "<test/>");
        assert!(archive.by_name("[Content_Types].xml").is_ok());
        assert!(archive.by_name("word/styles.xml").is_ok());
        assert!(archive.by_name("word/_rels/document.xml.rels").is_ok());
    }
}
