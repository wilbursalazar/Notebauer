use percent_encoding::percent_decode_str;
use std::fs;
use std::path::{Component, Path, PathBuf};
use url::Url;

pub struct AssetRoot {
    scope: PathBuf,
    folder: PathBuf,
    index: Option<(notebauer_vault::Vault, String)>,
}

impl AssetRoot {
    pub fn new(root: &Path, id: &str) -> Self {
        let folder = Path::new(id).parent().filter(|path| {
            path.components()
                .all(|part| matches!(part, Component::Normal(_)))
        });
        Self {
            scope: root.to_owned(),
            folder: folder.map_or_else(|| root.to_owned(), |folder| root.join(folder)),
            index: None,
        }
    }

    pub fn indexed(vault: &notebauer_vault::Vault, id: &str) -> Self {
        let mut root = Self::new(vault.root(), id);
        root.index = Some((vault.clone(), id.to_owned()));
        root
    }

    pub fn index_links(&self, text: &str) -> Result<Vec<notebauer_vault::SubjectLink>, String> {
        self.index.as_ref().map_or(Ok(Vec::new()), |(vault, id)| {
            vault.index_links(id, text).map_err(|error| error.to_string())
        })
    }

    pub fn export_image(&self, location: &str) -> Option<String> {
        use base64::{engine::general_purpose::STANDARD, Engine as _};
        use std::io::Read;
        const MAX_IMAGE_BYTES: u64 = 8 * 1024 * 1024;
        let path = self.locate(location)?;
        let mime = match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
            "png" => "image/png",
            "jpg" | "jpeg" => "image/jpeg",
            "gif" => "image/gif",
            "webp" => "image/webp",
            _ => return None,
        };
        let mut data = Vec::new();
        fs::File::open(path).ok()?.take(MAX_IMAGE_BYTES + 1).read_to_end(&mut data).ok()?;
        (data.len() as u64 <= MAX_IMAGE_BYTES).then(|| format!("data:{mime};base64,{}", STANDARD.encode(data)))
    }

    fn locate(&self, location: &str) -> Option<PathBuf> {
        let raw = location
            .strip_prefix('<')
            .and_then(|path| path.strip_suffix('>'))
            .unwrap_or(location);
        let candidate = if raw.starts_with("file:") {
            Url::parse(raw).ok()?.to_file_path().ok()?
        } else {
            let decoded = percent_decode_str(raw).decode_utf8_lossy();
            if decoded.contains("://") {
                return None;
            }
            self.folder.join(decoded.as_ref())
        };
        let candidate = candidate.canonicalize().ok()?;
        (candidate.starts_with(&self.scope) && candidate.is_file()).then_some(candidate)
    }
}

pub fn stage(
    root: &AssetRoot,
    location: &str,
    job: &Path,
    card: usize,
    index: usize,
    color: bool,
) -> Option<String> {
    let path = root.locate(location)?;
    let format = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("png")
        .to_ascii_lowercase();
    if !matches!(
        format.as_str(),
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg"
    ) {
        return None;
    }
    let name = format!("image-{card}-{index}");
    if !color && format != "svg" {
        let filename = format!("{name}.png");
        return grayscale(&path, &job.join(&filename)).then_some(filename);
    }
    let filename = format!("{name}.{format}");
    fs::copy(path, job.join(&filename)).ok().map(|_| filename)
}

#[cfg(target_os = "macos")]
fn grayscale(source: &Path, destination: &Path) -> bool {
    use std::{ffi::CString, os::unix::ffi::OsStrExt};
    extern "C" {
        fn notebauer_gray_image(
            source: *const std::ffi::c_char,
            destination: *const std::ffi::c_char,
        ) -> bool;
    }
    let Ok(source) = CString::new(source.as_os_str().as_bytes()) else {
        return false;
    };
    let Ok(destination) = CString::new(destination.as_os_str().as_bytes()) else {
        return false;
    };
    unsafe { notebauer_gray_image(source.as_ptr(), destination.as_ptr()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_relative_links_and_confines_images_to_the_vault() {
        let parent = std::env::temp_dir().join(format!("notebauer-assets-{}", std::process::id()));
        let vault = parent.join("Vault");
        fs::create_dir_all(vault.join("Deck")).unwrap();
        fs::create_dir_all(vault.join("Images")).unwrap();
        fs::write(vault.join("Images/Photo space.png"), "fixture").unwrap();
        fs::write(parent.join("outside.png"), "outside").unwrap();
        let root = AssetRoot::new(&vault.canonicalize().unwrap(), "Deck/Card.md");
        let name = stage(&root, "../Images/Photo%20space.png", &parent, 3, 2, true).unwrap();
        assert_eq!(name, "image-3-2.png");
        assert_eq!(fs::read_to_string(parent.join(name)).unwrap(), "fixture");
        assert!(root.locate("../../outside.png").is_none());
        assert!(root.locate("https://example.test/photo.png").is_none());
        fs::remove_dir_all(parent).unwrap();
    }
}

#[cfg(not(target_os = "macos"))]
fn grayscale(source: &Path, destination: &Path) -> bool {
    let Ok(reader) =
        image::ImageReader::open(source).and_then(|reader| reader.with_guessed_format())
    else {
        return false;
    };
    let Ok(image) = reader.decode() else {
        return false;
    };
    let rgba = image.into_rgba8();
    let gray = image::GrayImage::from_fn(rgba.width(), rgba.height(), |x, y| {
        image::Luma([gray_pixel(rgba.get_pixel(x, y).0)])
    });
    gray.save(destination).is_ok()
}

#[cfg(not(target_os = "macos"))]
fn gray_pixel([r, g, b, alpha]: [u8; 4]) -> u8 {
    use std::sync::LazyLock;

    fn linear(value: f64) -> f64 {
        if value <= 0.04045 {
            value / 12.92
        } else {
            ((value + 0.055) / 1.055).powf(2.4)
        }
    }
    static CHANNEL: LazyLock<[f64; 256]> =
        LazyLock::new(|| std::array::from_fn(|i| linear(i as f64 / 255.0)));
    static CUTOFF: LazyLock<[f64; 255]> =
        LazyLock::new(|| std::array::from_fn(|i| linear((i as f64 + 0.5) / 255.0)));

    // Use the D50 luminance weights for sRGB before compositing against white.
    let luminance =
        0.2225 * CHANNEL[r as usize] + 0.7169 * CHANNEL[g as usize] + 0.0606 * CHANNEL[b as usize];
    let gray = CUTOFF.partition_point(|cutoff| *cutoff <= luminance) as u32;
    let alpha = u32::from(alpha);
    ((gray * alpha + 255 * (255 - alpha) + 127) / 255) as u8
}
