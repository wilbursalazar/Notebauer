// Link rewriting for card moves and renames: a port of Swift's NotebauerVault.rewriteLinks and the
// mapping in linkUpdates (Sources/Core/NotebauerVault.swift), with CardLinkParser's rules for where a
// wiki link can appear (Sources/Core/CardLinks.swift).
//
// Keys are compared with `folded` (lowercase + NFC). Swift lowercases, and Swift's String equality is
// canonical, so "Éclair" typed as NFC or NFD is one key in both apps.

use std::collections::HashMap;

use crate::search::folded;

/// One `[[…]]` (or `![[…]]`) in a text: the byte range of the brackets, and the text between them.
#[derive(Debug, PartialEq)]
pub(crate) struct LinkSpan<'a> {
    pub start: usize,
    pub end: usize,
    pub raw: &'a str,
}

/// Every wiki link and embed in the text, in order, skipping code (fenced, indented, inline),
/// backslash escapes and the inside of Markdown `[label](target)` links, as Swift's parser does.
pub(crate) fn wiki_spans(text: &str) -> Vec<LinkSpan<'_>> {
    let bytes = text.as_bytes();
    let mut spans = Vec::new();
    if !text.contains("[[") {
        return spans;
    }
    let mut fence: Option<(u8, usize)> = None;
    let mut line_start = 0;
    while line_start < bytes.len() {
        let end = text[line_start..].find('\n').map_or(bytes.len(), |n| line_start + n + 1);
        let mut first = line_start;
        while first < end && bytes[first] == b' ' && first - line_start < 4 {
            first += 1;
        }
        if first - line_start <= 3 && first < end && (bytes[first] == b'`' || bytes[first] == b'~') {
            let marker = bytes[first];
            let mut after = first;
            while after < end && bytes[after] == marker {
                after += 1;
            }
            let count = after - first;
            if count >= 3 {
                match fence {
                    Some((open, need)) => {
                        if open == marker && count >= need && text[after..end].trim().is_empty() {
                            fence = None;
                        }
                    }
                    None => fence = Some((marker, count)),
                }
                line_start = end;
                continue;
            }
        }
        if fence.is_some() || first - line_start >= 4 || bytes.get(line_start) == Some(&b'\t') {
            line_start = end;
            continue;
        }
        let mut i = line_start;
        while i < end {
            match bytes[i] {
                b'\\' => {
                    i = (i + 2).min(end);
                    continue;
                }
                b'`' => {
                    let mut after = i;
                    while after < end && bytes[after] == b'`' {
                        after += 1;
                    }
                    let ticks = &text[i..after];
                    i = text[after..end].find(ticks).map_or(after, |close| after + close + ticks.len());
                    continue;
                }
                b'[' if bytes.get(i + 1) == Some(&b'[') && i + 1 < end => {
                    if let Some(close) = text[i + 2..end].find("]]").filter(|&n| n > 0) {
                        let embed = i > line_start && bytes[i - 1] == b'!';
                        let _ = embed; // embeds are rewritten too (Swift: includeEmbeds)
                        spans.push(LinkSpan { start: i, end: i + 2 + close + 2, raw: &text[i + 2..i + 2 + close] });
                        i += 2 + close + 2;
                        continue;
                    }
                }
                b'[' => {
                    if let Some(next) = markdown_link_end(bytes, i, end) {
                        i = next;
                        continue;
                    }
                }
                _ => {}
            }
            i += 1;
        }
        line_start = end;
    }
    spans
}

/// The end of a Markdown `[label](target "title")` link starting at `i`, if there is one.
fn markdown_link_end(bytes: &[u8], i: usize, end: usize) -> Option<usize> {
    let mut label_end = i + 1;
    while label_end < end && bytes[label_end] != b']' {
        if bytes[label_end] == b'\\' && label_end + 1 < end {
            label_end += 1;
        }
        label_end += 1;
    }
    if !(label_end > i + 1 && label_end + 1 < end && bytes[label_end] == b']' && bytes[label_end + 1] == b'(') {
        return None;
    }
    let mut j = label_end + 2;
    while j < end && (bytes[j] == b' ' || bytes[j] == b'\t') {
        j += 1;
    }
    let angle = j < end && bytes[j] == b'<';
    let target_start = if angle { j + 1 } else { j };
    if angle {
        j += 1;
    }
    let mut depth = 0;
    while j < end {
        let c = bytes[j];
        if c == b'\\' && j + 1 < end {
            j += 2;
            continue;
        }
        if angle && c == b'>' {
            break;
        }
        if !angle {
            if c == b'(' {
                depth += 1;
            }
            if c == b')' {
                if depth == 0 {
                    break;
                }
                depth -= 1;
            }
            if c.is_ascii_whitespace() {
                break;
            }
        }
        j += 1;
    }
    let target_end = j;
    if angle && j < end && bytes[j] == b'>' {
        j += 1;
    }
    while j < end && (bytes[j] == b' ' || bytes[j] == b'\t') {
        j += 1;
    }
    if j < end && (bytes[j] == b'"' || bytes[j] == b'\'') {
        let quote = bytes[j];
        j += 1;
        while j < end && bytes[j] != quote {
            if bytes[j] == b'\\' && j + 1 < end {
                j += 1;
            }
            j += 1;
        }
        if j < end {
            j += 1;
        }
        while j < end && (bytes[j] == b' ' || bytes[j] == b'\t') {
            j += 1;
        }
    }
    (target_end > target_start && j < end && bytes[j] == b')').then_some(j + 1)
}

/// Swift's WikiTarget.path: the card part (before `#` and `|`), trimmed, without `.md` or a leading `/`.
pub(crate) fn link_path(raw: &str) -> &str {
    let destination = raw.split('|').next().unwrap_or_default();
    let mut path = destination.split('#').next().unwrap_or_default().trim();
    let suffix = path.len().saturating_sub(3);
    if path.get(suffix..).is_some_and(|extension| extension.eq_ignore_ascii_case(".md")) {
        path = &path[..suffix];
    }
    path.strip_prefix('/').unwrap_or(path)
}

/// Rewrites every link whose card path (folded) is a key to the mapped path, keeping everything
/// after the name (`#Heading`, `|Label`). One pass, so A→B and B→C at once never turns A into C.
/// `None` when nothing changed.
pub fn rewrite_links(text: &str, mapping: &HashMap<String, String>) -> Option<String> {
    if mapping.is_empty() {
        return None;
    }
    let mut result = String::with_capacity(text.len());
    let mut last = 0;
    let mut changed = false;
    for span in wiki_spans(text) {
        let Some(new_path) = mapping.get(&folded(link_path(span.raw))) else { continue };
        let suffix = span.raw.find(['#', '|']).map_or("", |at| &span.raw[at..]);
        result.push_str(&text[last..span.start]);
        result.push_str("[[");
        result.push_str(new_path);
        result.push_str(suffix);
        result.push_str("]]");
        last = span.end;
        changed = true;
    }
    changed.then(|| result + &text[last..])
}

fn name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

/// The link rewrites a set of moves needs (Swift's linkUpdates mapping). `paths` are every card's
/// vault path without `.md`, before the moves; `moves` are (old, new) paths without `.md`.
/// - A link by folder path follows to the new path.
/// - A link by bare name follows when the name was unique (or the card sat at the vault's top);
///   it stays a bare name when the new name is unique afterwards, else becomes the full path.
pub fn link_mapping(paths: &[String], moves: &[(String, String)]) -> HashMap<String, String> {
    let mut before: HashMap<String, usize> = HashMap::new();
    for path in paths {
        *before.entry(folded(name(path))).or_default() += 1;
    }
    let changed: HashMap<String, &str> = moves.iter().map(|(old, new)| (folded(old), new.as_str())).collect();
    let mut after: HashMap<String, usize> = HashMap::new();
    for path in paths {
        let now = changed.get(&folded(path)).copied().unwrap_or(path);
        *after.entry(folded(name(now))).or_default() += 1;
    }
    let mut mapping = HashMap::new();
    for (old, new) in moves {
        if old == new {
            continue;
        }
        if old.contains('/') {
            mapping.insert(folded(old), new.clone());
        }
        let (old_name, new_name) = (name(old), name(new));
        if old == old_name || before.get(&folded(old_name)) == Some(&1) {
            let target = if after.get(&folded(new_name)) == Some(&1) { new_name } else { new.as_str() };
            if old_name != target {
                mapping.insert(folded(old_name), target.to_owned());
            }
        }
    }
    mapping
}

#[cfg(test)]
mod tests {
    use super::*;

    fn map(pairs: &[(&str, &str)]) -> HashMap<String, String> {
        pairs.iter().map(|(a, b)| (folded(a), b.to_string())).collect()
    }

    #[test]
    fn keeps_labels_fragments_and_embeds() {
        let m = map(&[("Old", "New")]);
        let text = "See [[Old]], [[old#Part two|the part]], [[Old|label]], ![[Old]] and [[Old.md]] and [[/Old]].";
        assert_eq!(
            rewrite_links(text, &m).unwrap(),
            "See [[New]], [[New#Part two|the part]], [[New|label]], ![[New]] and [[New]] and [[New]]."
        );
        assert_eq!(rewrite_links("[[Other]] and [[#Heading]]", &m), None);
    }

    #[test]
    fn skips_code_escapes_and_markdown_links() {
        let m = map(&[("Old", "New")]);
        let text = "`[[Old]]` \\[[Old]] [x](a[[Old]]b) ``a [[Old]] b``\n```\n[[Old]]\n```\n    [[Old]]\n\t[[Old]]\n~~~~\n[[Old]]\n~~~\nstill fenced [[Old]]\n~~~~\n[[Old]]";
        let out = rewrite_links(text, &m).unwrap();
        assert_eq!(out.matches("[[Old]]").count(), 9);
        assert!(out.ends_with("[[New]]"));
        assert_eq!(out.matches("[[New]]").count(), 1);
    }

    #[test]
    fn one_pass_never_chains_renames() {
        let m = map(&[("A", "B"), ("B", "C")]);
        assert_eq!(rewrite_links("[[A]] [[B]]", &m).unwrap(), "[[B]] [[C]]");
    }

    #[test]
    fn matches_accented_names_in_either_form() {
        let nfd = "E\u{301}clair";
        let m = map(&[("Éclair", "Pastry")]);
        assert_eq!(rewrite_links(&format!("[[{nfd}]]"), &m).unwrap(), "[[Pastry]]");
    }

    #[test]
    fn mapping_follows_swift_for_unique_and_ambiguous_names() {
        let paths: Vec<String> = ["Zettel/21 Memory", "Quick/Note", "Research/Note", "Top", "Quick/Solo"]
            .iter().map(|s| s.to_string()).collect();
        // A unique name moves: bare links stay bare, path links follow.
        let m = link_mapping(&paths, &[("Quick/Solo".into(), "Research/Solo".into())]);
        assert_eq!(m.get(&folded("quick/solo")).map(String::as_str), Some("Research/Solo"));
        assert_eq!(m.get(&folded("solo")), None, "same bare name needs no rewrite");
        // Renamed to a name that is now shared: bare links become the full path.
        let m = link_mapping(&paths, &[("Quick/Solo".into(), "Quick/Note".into())]);
        assert_eq!(m.get(&folded("solo")).map(String::as_str), Some("Quick/Note"));
        // An ambiguous name: only links by path follow; bare [[Note]] is left alone.
        let m = link_mapping(&paths, &[("Quick/Note".into(), "Quick/Memo".into())]);
        assert_eq!(m.get(&folded("quick/note")).map(String::as_str), Some("Quick/Memo"));
        assert_eq!(m.get(&folded("note")), None);
        // A top-level card's bare name always follows.
        let m = link_mapping(&paths, &[("Top".into(), "Quick/Top Renamed".into())]);
        assert_eq!(m.get(&folded("top")).map(String::as_str), Some("Top Renamed"));
    }

    #[test]
    fn folder_moves_rewrite_path_links() {
        let paths: Vec<String> = ["Topics/Logic/Modal", "Topics/Logic/Syllogism", "Quick/Modal"]
            .iter().map(|s| s.to_string()).collect();
        let moves = vec![
            ("Topics/Logic/Modal".to_string(), "Topics/Reasoning/Modal".to_string()),
            ("Topics/Logic/Syllogism".to_string(), "Topics/Reasoning/Syllogism".to_string()),
        ];
        let m = link_mapping(&paths, &moves);
        let text = "[[Topics/Logic/Modal#Box|box]] [[Syllogism]] [[Modal]]";
        assert_eq!(rewrite_links(text, &m).unwrap(), "[[Topics/Reasoning/Modal#Box|box]] [[Syllogism]] [[Modal]]");
    }
}
