var workshop = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/researchers-workshop.js
  var researchers_workshop_exports = {};
  __export(researchers_workshop_exports, {
    citationEdit: () => citationEdit,
    cite: () => cite,
    citedWorks: () => citedWorks,
    deskOverview: () => deskOverview,
    deskThemes: () => deskThemes,
    findDuplicateSource: () => findDuplicateSource,
    newSourceFrontmatter: () => newSourceFrontmatter,
    sourceInfo: () => sourceInfo,
    sourceSearchTerms: () => sourceSearchTerms,
    sourceUses: () => sourceUses2
  });

  // ../ui/src/desktop/zotero-citations.js
  var header = /^\uFEFF?---[ \t]*\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\n|$)/;
  var definition = /^\[\^([^\]\s]+)\]:[ \t]*(.*)$/;
  var sourceLine = /^(?:\[\d+\][ \t]*)?Source:[ \t]*(.+)$/i;
  var zoteroLink = /(?<!!)\[((?:\\.|[^\]\\\n])*)\]\((zotero:\/\/[^)\s]+)\)/gi;
  function cardMarkdown(raw) {
    const text = raw.replace(/\r\n?/g, "\n");
    const metadata = header.exec(text)?.[0] ?? "";
    const lines = text.slice(metadata.length).split("\n");
    const definitions = /* @__PURE__ */ new Map();
    const definitionLines = /* @__PURE__ */ new Set();
    const sources = [];
    let fence = "";
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (mark) {
        if (!fence) fence = mark[1];
        else if (mark[1].startsWith(fence) && !mark[2].trim()) fence = "";
        continue;
      }
      if (fence) continue;
      const note = definition.exec(line);
      if (note) {
        const parts = [note[2].trim()];
        definitionLines.add(index);
        while (/^(?: {4}|\t)[ \t]*\S/.test(lines[index + 1] ?? "")) {
          definitionLines.add(++index);
          parts.push(lines[index]);
        }
        const body = parts.join("\n");
        if (!definitions.has(note[1])) {
          definitions.set(note[1], body);
          sources.push({ label: note[1], body });
        }
      } else {
        const source = sourceLine.exec(line);
        if (source) sources.push({ label: null, body: source[1].trim() });
      }
    }
    return { metadata, lines, definitions, definitionLines, sources };
  }
  function destination(raw) {
    try {
      const url = new URL(raw);
      if (url.protocol !== "zotero:" || !["select", "open-pdf", "open"].includes(url.hostname) || url.username || url.password || url.port) return null;
      const item = /^\/(?:library|groups\/(\d+))\/items\/([a-z0-9]+)$/i.exec(url.pathname);
      return item && {
        action: url.hostname === "open" ? "open-pdf" : url.hostname,
        library: item[1] ?? "personal",
        key: item[2],
        page: url.searchParams.get("page") ?? ""
      };
    } catch {
      return null;
    }
  }
  function linkedSources(body, label) {
    const visible = body.replace(/(`+)([^\n]*?)\1/g, (value) => " ".repeat(value.length));
    const links = [...visible.matchAll(zoteroLink)].map((match) => ({ match, item: destination(match[2]) })).filter((link) => link.item);
    const items = links.filter((link) => link.item.action === "select");
    if (!items.length) return links.map(({ item, match }) => ({
      ...item,
      title: match[1],
      label,
      text: links.length === 1 ? body : match[0]
    }));
    return items.map(({ item, match }, index) => {
      const next = items[index + 1]?.match.index ?? body.length;
      const end = match.index + match[0].length;
      const pdf = links.find((link) => link.item.action === "open-pdf" && link.item.library === item.library && link.match.index >= end && link.match.index < next);
      const page = pdf?.match[1] ?? body.slice(end, next).trim().replace(/^[,; ]+|[.;) ]+$/g, "");
      const text = items.length === 1 ? body : body.slice(match.index, next).trim().replace(/\s*(?:;|,|and)\s*$/i, "");
      return { ...item, attachment: pdf?.item.key, page, title: match[1], label, text };
    });
  }
  var linkLabel = (text) => text.replace(/[\r\n]+/g, " ").replace(/[\[\]]/g, "\\$&");
  function zoteroMarkdown(html) {
    const marks = { i: "*", em: "*", b: "**", strong: "**" };
    const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
    return (html ?? "").replace(/<(\/)?\s*([a-z][\w-]*)\b[^>]*>/gi, (_, close, tag) => marks[tag.toLowerCase()] ?? (close && ["div", "li", "p"].includes(tag.toLowerCase()) ? " " : "")).replace(/&(#(?:x[\da-f]+|\d+)|[a-z]+);/gi, (entity, name) => {
      if (!name.startsWith("#")) return entities[name] ?? entity;
      const hex = name[1].toLowerCase() === "x";
      const value = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
      return value > 0 && value <= 1114111 && !(value >= 55296 && value <= 57343) ? String.fromCodePoint(value) : entity;
    }).replace(/\s+/g, " ").trim();
  }
  function formatZoteroCitation({ library, key, title, citation: citation2, attachment }, locator = "", pdfPage = "") {
    const path = library === "personal" ? "library" : `groups/${library}`;
    const page = locator.trim().replace(/[\r\n]+/g, " ");
    const text = (zoteroMarkdown(citation2) || title || `Zotero item ${key}`).trim().replace(/\.$/, "");
    const parenthetical = text.startsWith("(") && text.endsWith(")");
    const label = parenthetical ? text.slice(1, -1) : text;
    const item = `[${linkLabel(label)}](zotero://select/${path}/items/${key})`;
    const firstPage = pdfPage.trim() || /^(?:pp?\.\s*)?(\d+)(?:\s*[-–—]\s*\d+)?$/i.exec(page)?.[1];
    const location = attachment && /^[1-9]\d*$/.test(firstPage ?? "") ? `[${linkLabel(page)}](zotero://open-pdf/${path}/items/${attachment}?page=${firstPage})` : linkLabel(page);
    const notes = page ? `${item}, ${location}` : item;
    return parenthetical ? `(${notes}).` : `${notes}.`;
  }
  function legacyCitation(metadata, sources) {
    const fields = /* @__PURE__ */ new Map();
    for (const line2 of metadata.split("\n")) {
      const match = /^(zotero(?:-library|-pdf|-cite)?):[ \t]*(.+)$/.exec(line2);
      if (!match) continue;
      const value = match[2].trim();
      if (value.startsWith('"')) {
        try {
          fields.set(match[1], JSON.parse(value));
        } catch {
          continue;
        }
      } else fields.set(match[1], value.replace(/^'(.*)'$/, "$1"));
    }
    const key = fields.get("zotero");
    const library = fields.get("zotero-library") || "personal";
    if (typeof key !== "string" || !/^[a-z0-9]+$/i.test(key) || typeof library !== "string" || library !== "personal" && !/^\d+$/.test(library)) return null;
    const title = typeof fields.get("zotero-cite") === "string" ? fields.get("zotero-cite") : `Zotero item ${key}`;
    const pdf = fields.get("zotero-pdf");
    const attachment = typeof pdf === "string" && /^[a-z0-9]+$/i.test(pdf) ? pdf : null;
    const line = sources.findLast((source) => source.label === null)?.body;
    const base = title.trim().replace(/[.)]+$/, "");
    const page = base && line?.startsWith(base) ? line.slice(base.length).replace(/^[,; ]+|[.) ]+$/g, "") : "";
    return {
      action: "select",
      library,
      key,
      title,
      page,
      label: null,
      text: formatZoteroCitation({ library, key, title, attachment }, page)
    };
  }
  function researchCitations(raw) {
    const { metadata, definitions, sources } = cardMarkdown(raw);
    const linked = sources.flatMap(({ body, label }) => linkedSources(body, label));
    const legacy = legacyCitation(metadata, sources);
    if (legacy && !linked.some((item) => item.library === legacy.library && item.key === legacy.key)) linked.push(legacy);
    const unique = [...new Map(linked.map((item) => [item.text, item])).values()];
    if (unique.length) return unique;
    const fallback = definitions.values().next().value ?? sources.find((source) => source.label === null)?.body;
    return fallback ? [{ text: fallback }] : [];
  }

  // ../ui/src/shared/same-source.mjs
  var FRONTMATTER = /^---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
  var SOURCE_LINE = /^(?:\[[0-9]+\][ \t]*)?Source:[ \t]*([^\r\n]*)$/gm;
  var FOOTNOTE = /^\[\^([^\]\s]+)\]:[ \t]*([^\r\n]*)$/gm;
  var SOURCE_CARD = /^Source card:[ \t]*(\[\[[^\]\r\n]+\]\]|\[[^\]\r\n]*\]\([^)\r\n]+\))[ \t]*$/m;
  var PAGE = /,\s*((?:pp?\.\s*)?)(?:[0-9]+|[ivxlcdm]+)(?:\s*[–—-]\s*(?:[0-9]+|[ivxlcdm]+))?\s*\.?\s*$/i;
  function citation(text) {
    if (text.includes("[[") || text.includes("zotero://") || !/\p{L}/u.test(text)) return false;
    if (/^\[[^\]]+\]\(https?:\/\//.test(text)) return true;
    const title = [...text].findIndex((character) => '*_“"'.includes(character));
    return title >= 0 && title <= 60;
  }
  var plain = (text) => text.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_]/g, "").replace(/\s+/g, " ").trim();
  function typedSource(text) {
    const body = text.replace(FRONTMATTER, "");
    const lines = [...body.matchAll(SOURCE_LINE)].map((match) => match[1].trim()).filter(Boolean);
    let form = "line";
    let found = lines.at(-1);
    if (!found) {
      form = "footnote";
      found = [...body.matchAll(FOOTNOTE)].map((match) => match[2].trim()).find((note) => note && citation(note));
    }
    if (!found) return null;
    const page = PAGE.exec(found);
    const base = (page ? found.slice(0, page.index) : found).trim().replace(/\.$/, "");
    const link = form === "line" ? SOURCE_CARD.exec(body)?.[1] ?? null : null;
    return { typed: true, form, base, pagePrefix: page && !page[1] ? "" : "p. ", label: plain(base), link };
  }
  function typedCitation(source, page = "") {
    const location = page.trim().replace(/[\r\n]+/g, " ").replace(/\.$/, "");
    if (!location) return `${source.base}.`;
    const prefixed = /^[0-9ivxlcdm]+(?:\s*[–—-]\s*[0-9ivxlcdm]+)?$/i.test(location) ? source.pagePrefix + location : location;
    return `${source.base}, ${prefixed}.`;
  }

  // ../ui/src/shared/source-identity.mjs
  var FRONTMATTER2 = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
  var SOURCE_LINE2 = /^(?:\[\d+\][ \t]*)?Source:[ \t]*(.+)$/i;
  var SOURCE_CARD_LINE = /^Source card:[ \t]*(.+)$/i;
  var FOOTNOTE2 = /^\[\^([^\]\s]+)\]:[ \t]*(.+)$/;
  var WIKI = /\[\[([^\]|#\r\n]+)(?:#[^\]|\r\n]*)?(?:\|[^\]\r\n]*)?\]\]/g;
  var PAGE2 = /,\s*(?:pp?\.\s*)?((?:[0-9]+|[ivxlcdm]+)(?:\s*[–—-]\s*(?:[0-9]+|[ivxlcdm]+))?)\s*\.?\s*$/i;
  function normalize(text) {
    return String(text ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  }
  var clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
  var fileName = (id) => String(id ?? "").split("/").at(-1).replace(/\.md$/i, "");
  var doiOf = (text) => /\b(10\.\d{4,9}\/[^\s"<>]+[^\s"<>.,;)])/.exec(text ?? "")?.[1]?.toLowerCase() ?? "";
  var isbnOf = (text) => String(text ?? "").replace(/[\s-]/g, "").toUpperCase();
  function frontmatter(raw) {
    const match = FRONTMATTER2.exec(String(raw ?? ""));
    const fields = {};
    if (!match) return fields;
    for (const line of match[1].split(/\r?\n/)) {
      const pair = /^([A-Za-z][\w-]*):[ \t]*(.*)$/.exec(line);
      if (pair) fields[pair[1].toLowerCase()] = pair[2].trim().replace(/^(['"])(.*)\1$/, "$2");
    }
    return fields;
  }
  function readSource(raw, id = "") {
    const text = String(raw ?? "");
    const meta = frontmatter(text);
    const body = text.replace(FRONTMATTER2, "");
    const heading = /^#\s+(.+)$/m.exec(body)?.[1]?.trim() ?? fileName(id);
    const citation2 = body.split(/\r?\n/).map((line) => SOURCE_LINE2.exec(line.trim())?.[1]).find(Boolean)?.trim() ?? "";
    const [author, title] = heading.includes(" — ") ? heading.split(" — ", 2) : ["", heading];
    const fromCitation = /[*_]([^*_]+)[*_]|“([^”]+)”|"([^"]+)"/.exec(citation2);
    const ids = {
      doi: (meta.doi || doiOf(citation2)).toLowerCase(),
      isbn: isbnOf(meta.isbn),
      arxiv: clean(meta.arxiv).toLowerCase().replace(/v\d+$/, ""),
      url: clean(meta.url) || /(https?:\/\/[^\s)>\]]+)/.exec(citation2)?.[1]?.replace(/[.,;]$/, "") || ""
    };
    return { id, title: clean(meta.title) || clean(title) || clean(fromCitation?.slice(1).find(Boolean)), author: clean(meta.author) || clean(author), citation: citation2, ids };
  }
  function titleKey(title) {
    const main = normalize(String(title).split(/[:?!]\s/)[0]);
    return main.length >= 3 ? main : normalize(title);
  }
  var NAME_FILLER = /* @__PURE__ */ new Set(["saint", "st", "of", "the", "de", "da", "del", "di", "van", "von", "der", "la", "le", "and", "ed", "eds", "trans", "jr", "sr"]);
  var nameWords = (author) => normalize(String(author).split(/;| and |&/)[0]).split(" ").filter((word) => word.length > 1 && !NAME_FILLER.has(word));
  var sameAuthor = (a, b) => {
    const theirs = new Set(nameWords(b));
    return nameWords(a).some((word) => theirs.has(word));
  };
  function citesSource(line, source) {
    const links = [...String(line).matchAll(WIKI)].map((match) => normalize(fileName(match[1])));
    const own = normalize(fileName(source.id));
    if (own && links.includes(own)) return true;
    const said = ` ${normalize(line)} `;
    for (const [kind, value] of Object.entries(source.ids ?? {})) {
      if (!value || kind === "url") continue;
      if (kind === "doi" ? doiOf(line) === value : said.includes(` ${normalize(value)} `)) return true;
    }
    const title = titleKey(source.title);
    if (!title || !said.includes(` ${title} `)) return false;
    const names = nameWords(source.author);
    return !names.length || names.some((name) => said.includes(` ${name} `));
  }
  var citationPage = (line) => PAGE2.exec(String(line).replace(/\[\^[^\]]+\]$/, "").trim())?.[1]?.replace(/\s+/g, "") ?? "";
  function citations(raw) {
    const found = [];
    for (const line of String(raw ?? "").replace(FRONTMATTER2, "").split(/\r?\n/)) {
      const trimmed = line.trim();
      const value = SOURCE_LINE2.exec(trimmed)?.[1] ?? SOURCE_CARD_LINE.exec(trimmed)?.[1] ?? FOOTNOTE2.exec(trimmed)?.[2];
      if (value) found.push(value.trim());
    }
    return found;
  }
  var pageOrder = (a, b) => (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0) || a.localeCompare(b);
  function sourceUses(source, files) {
    const cards = [], manuscripts = [];
    for (const file of files ?? []) {
      if (!file?.id || file.id === source.id) continue;
      let count = 0;
      const pages = /* @__PURE__ */ new Set();
      for (const line of citations(file.raw)) {
        if (!citesSource(line, source)) continue;
        count++;
        const page = citationPage(line);
        if (page) pages.add(page);
      }
      if (!count && !file.links) continue;
      const entry = { id: file.id, title: file.title || fileName(file.id), pages: [...pages].sort(pageOrder) };
      if (file.manuscript) manuscripts.push({ ...entry, count: Math.max(count, 1) });
      else cards.push(entry);
    }
    const byTitle = (a, b) => a.title.localeCompare(b.title, void 0, { numeric: true, sensitivity: "base" });
    return { cards: cards.sort(byTitle), manuscripts: manuscripts.sort(byTitle) };
  }
  var sourceSearchTerm = (source) => String(source.title ?? "").split(/[:?!]\s/)[0].replace(/[*_“”"]/g, "").trim();
  function duplicateSource(fields, sources) {
    const wanted = {
      doi: doiOf(fields.doi) || doiOf(fields.url),
      isbn: isbnOf(fields.isbn),
      arxiv: clean(fields.arxiv).toLowerCase().replace(/v\d+$/, ""),
      url: clean(fields.url).replace(/\/$/, "")
    };
    const title = titleKey(fields.title ?? "");
    for (const { id, raw } of sources ?? []) {
      const known = readSource(raw, id);
      if (wanted.doi && known.ids.doi === wanted.doi) return id;
      if (wanted.isbn && known.ids.isbn === wanted.isbn) return id;
      if (wanted.arxiv && known.ids.arxiv === wanted.arxiv) return id;
      if (wanted.url && !wanted.doi && known.ids.url.replace(/\/$/, "") === wanted.url) return id;
      if (title && titleKey(known.title) === title && (!nameWords(fields.author ?? "").length || !nameWords(known.author).length || sameAuthor(fields.author, known.author))) return id;
    }
    return null;
  }
  function sourceFrontmatter(fields) {
    const lines = [];
    if (doiOf(fields.doi)) lines.push(`doi: ${doiOf(fields.doi)}`);
    if (isbnOf(fields.isbn)) lines.push(`isbn: ${isbnOf(fields.isbn)}`);
    if (clean(fields.arxiv)) lines.push(`arxiv: ${clean(fields.arxiv)}`);
    return lines.length ? `---
${lines.join("\n")}
---
` : "";
  }

  // src/prose.js
  function prose(text) {
    let fence;
    return text.replace(/^.*$/gm, (line) => {
      const mark = /^ {0,3}(\x60{3,}|~{3,})/.exec(line)?.[1];
      if (fence || mark) {
        if (!fence) fence = mark;
        else if (mark?.startsWith(fence) && line.trim() === mark) fence = null;
        return " ".repeat(line.length);
      }
      return line.replace(/\x60+[^\x60]*?\x60+/g, (match) => " ".repeat(match.length));
    });
  }

  // src/desk.js
  var FRONTMATTER3 = /^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
  var fileName2 = (id) => String(id ?? "").split("/").at(-1).replace(/\.md$/i, "");
  var order = new Intl.Collator(void 0, { numeric: true, sensitivity: "base" });
  function proseWords(text) {
    const body = String(text ?? "").replace(FRONTMATTER3, "").replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/).filter((line) => !/^\s*(?:\[\^[^\]]+\]:|(?:\[\d+\][ \t]*)?Source(?: card)?:)/i.test(line)).join("\n").replace(/\[\^[^\]]+\]/g, "").replace(/!?\[\[([^\]|]*\|)?([^\]]*)\]\]/g, "$2").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
    return body.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
  }
  function readNote(raw, id) {
    const text = String(raw ?? "").replace(FRONTMATTER3, "");
    const title = /^#\s+(.+)$/m.exec(text)?.[1]?.trim() ?? fileName2(id);
    const cited = citations(text);
    const tags = new Set([...text.matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]*\p{L}[\p{L}\p{N}_/-]*)/gu)].map((match) => match[1].toLowerCase()));
    const body = text.split(/\r?\n/).filter((line) => line.trim() && !/^#{1,6}\s/.test(line) && !/^\s*(?:\[\^[^\]]+\]:|(?:\[\d+\][ \t]*)?Source(?: card)?:)/i.test(line)).join(" ").replace(/^\s*>\s?/gm, "").replace(/(?:^|\s)#[\p{L}\p{N}_/-]+/gu, " ").replace(/\s+/g, " ").trim();
    const first = cited[0] ?? "";
    const page = first ? citationPage(first) : "";
    const source = first.replace(/,\s*(?:pp?\.\s*)?[0-9ivxlcdm]+(?:\s*[–—-]\s*[0-9ivxlcdm]+)?\s*\.?\s*$/i, "").replace(/\.$/, "").trim();
    return { id, title, quote: body, source, page, tags: [...tags] };
  }
  var sourceLabel = (citation2) => citation2.replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, "$2").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_]/g, "").trim();
  function noteUsed(note, chapterText, chapterCitations = citations(chapterText)) {
    const said = ` ${normalize(chapterText)} `;
    const links = [...String(chapterText).matchAll(/\[\[([^\]|#]+)/g)].map((match) => normalize(fileName2(match[1])));
    if (links.includes(normalize(fileName2(note.id))) || links.includes(normalize(note.title))) return true;
    const words = normalize(note.quote).split(" ").filter(Boolean);
    for (let start = 0; start + 8 <= Math.min(words.length, 60); start += 4) {
      if (said.includes(` ${words.slice(start, start + 8).join(" ")} `)) return true;
    }
    if (!note.source) return false;
    const work = { id: "", title: titleOf(note.source), author: authorOf(note.source), ids: {} };
    if (!work.title) return false;
    return chapterCitations.some((line) => citesSource(line, work) && (!note.page || citationPage(line) === note.page));
  }
  var titleOf = (citation2) => /[*_]([^*_]+)[*_]|“([^”]+)”|"([^"]+)"/.exec(citation2)?.slice(1).find(Boolean)?.trim() ?? "";
  var authorOf = (citation2) => {
    const at = citation2.search(/[*_“"]/);
    return at > 0 ? citation2.slice(0, at).replace(/[,\s]+$/, "") : "";
  };
  function deskOverview(project) {
    const library = (project.sources ?? []).map(({ id, raw }) => readSource(raw, id));
    const usage = new Map(library.map((source) => [source.id, { cites: 0, chapters: /* @__PURE__ */ new Set(), pages: /* @__PURE__ */ new Set(), notes: 0 }]));
    const unknown = /* @__PURE__ */ new Map();
    const chapters = [];
    for (const chapter of project.chapters ?? []) {
      const cited = citations(chapter.text);
      const notes = (chapter.notes ?? []).map(({ id, raw }) => readNote(raw, id));
      const unused = notes.filter((note) => !noteUsed(note, chapter.text, cited));
      const named = /* @__PURE__ */ new Set();
      let pagesMissing = 0;
      for (const line of cited) {
        const match = library.find((source) => citesSource(line, source));
        if (!citationPage(line) && !/https?:\/\//.test(line)) pagesMissing++;
        if (match) {
          const use = usage.get(match.id);
          use.cites++;
          use.chapters.add(chapter.title);
          if (citationPage(line)) use.pages.add(citationPage(line));
          named.add(match.id);
        } else {
          const label = sourceLabel(line.replace(/,\s*(?:pp?\.\s*)?[0-9ivxlcdm]+(?:\s*[–—-]\s*[0-9ivxlcdm]+)?\s*\.?\s*$/i, "").replace(/\.$/, ""));
          if (label) {
            unknown.set(label, (unknown.get(label) ?? 0) + 1);
            named.add(label);
          }
        }
      }
      for (const note of notes) {
        const match = note.source && library.find((source) => citesSource(note.source, source));
        if (match) usage.get(match.id).notes++;
      }
      chapters.push({
        id: chapter.id,
        title: chapter.title,
        words: proseWords(chapter.text),
        target: chapter.target ?? null,
        notes: notes.length,
        used: notes.length - unused.length,
        unused: unused.map(({ id, title }) => ({ id, title })),
        cited: cited.length,
        sources: named.size,
        pagesMissing
      });
    }
    const sources = library.map((source) => {
      const use = usage.get(source.id);
      return { id: source.id, title: source.title, author: source.author, cites: use.cites, chapters: [...use.chapters], pages: [...use.pages].sort(pageOrder2), notes: use.notes };
    }).filter((source) => source.cites || source.notes).sort((a, b) => b.cites - a.cites || order.compare(a.title, b.title));
    return {
      title: project.title,
      words: chapters.reduce((sum, chapter) => sum + chapter.words, 0),
      chapters,
      sources,
      uncited: [...unknown].map(([label, cites]) => ({ label, cites })).sort((a, b) => b.cites - a.cites || order.compare(a.label, b.label))
    };
  }
  var pageOrder2 = (a, b) => (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0) || a.localeCompare(b);
  function deskThemes(notes, chosen = null) {
    const read = notes.map(({ id, raw }) => readNote(raw, id));
    const counts = /* @__PURE__ */ new Map();
    for (const note of read) for (const tag of note.tags) {
      if (!counts.has(tag)) counts.set(tag, { notes: 0, sources: /* @__PURE__ */ new Set() });
      counts.get(tag).notes++;
      counts.get(tag).sources.add(sourceLabel(note.source) || "—");
    }
    const tags = [...counts].map(([tag, { notes: count, sources }]) => ({ tag, notes: count, sources: sources.size })).sort((a, b) => b.sources - a.sources || b.notes - a.notes || order.compare(a.tag, b.tag));
    const wanted = chosen?.toLowerCase().replace(/^#/, "");
    const groups = /* @__PURE__ */ new Map();
    for (const note of wanted ? read.filter((item) => item.tags.includes(wanted)) : []) {
      const label = sourceLabel(note.source) || "Your own notes";
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push({ id: note.id, title: note.title, quote: note.quote.length > 320 ? note.quote.slice(0, 317).trimEnd() + "…" : note.quote, page: note.page });
    }
    return {
      tags,
      groups: [...groups].map(([source, list]) => ({ source, notes: list.sort((a, b) => pageOrder2(a.page, b.page)) })).sort((a, b) => (a.source === "Your own notes") - (b.source === "Your own notes") || order.compare(a.source, b.source))
    };
  }

  // src/researchers-workshop.js
  function cite(text, from, to, source, page) {
    const location = /^\d+\s*[-–—]\s*\d+$/.test(page.trim()) ? "pp. " + page.trim() : page;
    return citationEdit(text, from, to, typedCitation(source, location));
  }
  function citationEdit(text, from, to, citation2) {
    let n = 1;
    while (text.includes("[^cite-" + n + "]")) n++;
    const marker = "[^cite-" + n + "]";
    const note = "\n\n" + marker + ": " + citation2 + "\n";
    const changes = [{ from, to, insert: marker }];
    if (to === text.length) changes[0].insert += note;
    else changes.push({ from: text.length, insert: note });
    return { changes, caret: from + marker.length };
  }
  function citedWorks(raw) {
    const text = raw.replace(/<!-- notebauer-zotero-bibliography -->[\s\S]*?<!-- \/notebauer-zotero-bibliography -->/g, "");
    const { lines, sources, definitionLines } = cardMarkdown(text);
    const body = prose(lines.map((line, i) => definitionLines.has(i) ? "" : line).join("\n"));
    const used = new Set([...body.matchAll(/\[\^([^\]\s]+)\]/g)].map((m) => m[1]));
    const manual = /* @__PURE__ */ new Set(), zotero = /* @__PURE__ */ new Map();
    for (const { body: note, label } of sources) {
      if (label !== null && !used.has(label)) continue;
      const linked = researchCitations("Source: " + note).filter((s) => s.action === "select");
      for (const { library, key } of linked) zotero.set(library + ":" + key, { library, key });
      if (linked.length) continue;
      const explicit = label === null || /^Source:\s+/i.test(note) || /^(?:ch\d+-)?cite-\d+$/.test(label);
      const source = typedSource((explicit ? "Source: " : "[^1]: ") + note.replace(/^Source:\s+/i, ""));
      if (source?.base) manual.add(source.base + ".");
    }
    return { manual: [...manual], sources: [...zotero.values()] };
  }
  var sourceInfo = (raw, id) => readSource(raw, id);
  function sourceSearchTerms(raw, id) {
    const source = readSource(raw, id);
    return [sourceSearchTerm(source), source.ids.doi].filter((term) => term && term.length >= 3);
  }
  var sourceUses2 = (raw, id, files) => sourceUses(readSource(raw, id), files);
  var findDuplicateSource = (fields, sources) => duplicateSource(fields, sources);
  var newSourceFrontmatter = (fields) => sourceFrontmatter(fields);
  return __toCommonJS(researchers_workshop_exports);
})();
module.exports.onload = () => { if (!self.registerEditorProvider) throw Error('Update Notebauer to a build with editor provider support.'); self.registerEditorProvider(workshop); };
