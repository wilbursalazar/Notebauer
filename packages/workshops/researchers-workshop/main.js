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
    citedWorks: () => citedWorks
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
  return __toCommonJS(researchers_workshop_exports);
})();
module.exports.onload = () => { if (!self.registerEditorProvider) throw Error('Update Notebauer to a build with editor provider support.'); self.registerEditorProvider(workshop); };
