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

  // src/writers-workshop.js
  var writers_workshop_exports = {};
  __export(writers_workshop_exports, {
    compare: () => compare,
    compileBook: () => compileBook,
    prepareBook: () => prepareBook,
    referenceEdit: () => referenceEdit,
    refreshReferences: () => refreshReferences,
    revisions: () => revisions,
    targets: () => targets
  });

  // ../ui/src/desktop/zotero-citations.js
  var header = /^\uFEFF?---[ \t]*\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\n|$)/;
  var definition = /^\[\^([^\]\s]+)\]:[ \t]*(.*)$/;
  var sourceLine = /^(?:\[\d+\][ \t]*)?Source:[ \t]*(.+)$/i;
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

  // src/writers-workshop.js
  function compare(left, right) {
    return [left, right].map(({ title, text }) => ({ title, text: readingText(text) }));
  }
  function readingText(raw) {
    return raw.replace(/^﻿?---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*\r?\n/, "").replace(/^<!-- (?:\/?notebauer-zotero-bibliography|nb-auto:\w+) -->\r?\n?/gm, "").replace(/<!--nb-(?:target|ref):[\w-]+-->/g, "").replace(/\[\^cite-(\d+)\]/g, "[^$1]");
  }
  function compileBook(chapters, front, back) {
    const { pages, problems } = prepareBook(chapters, front, back);
    if (problems.length) throw Error(problems.join("\n"));
    return pages;
  }
  function assemble(chapters, front, back) {
    return [
      ...front.trim() ? [{ id: "Front matter.md", text: front }] : [],
      ...chapters.map(({ id, text }, i) => {
        const { lines, definitions } = cardMarkdown(text);
        const body = lines.join("\n");
        const visible = prose(body);
        const scoped = body.replace(/\[\^([^\]\s]+)\]/g, (token, label, pos) => visible[pos] === "[" && definitions.has(label) ? "[^ch" + (i + 1) + "-" + label + "]" : token);
        return { id, text: scoped };
      }),
      ...back.trim() ? [{ id: "Back matter.md", text: back }] : []
    ];
  }
  function targets(text, counts = { Chapter: 0, Section: 0, Figure: 0, Table: 0 }) {
    const metadata = /^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*\r?\n/.exec(text)?.[0] ?? "";
    const lines = prose(text.slice(metadata.length)).split("\n");
    let pos = metadata.length;
    const result = [];
    for (const [i, line] of lines.entries()) {
      const start = pos;
      pos += line.length + 1;
      const kind = /^#\s+\S/.test(line) ? "Chapter" : /^#{2,6}\s+\S/.test(line) ? "Section" : /^ *!\[.*?\]\(.+?\)/.test(line) ? "Figure" : line.includes("|") && /^ *\|? *:?-+:? *\|/.test(lines[i + 1] ?? "") ? "Table" : null;
      if (!kind || line.trim() === "# Bibliography") continue;
      const heading = kind === "Chapter" || kind === "Section";
      const tag = /<!--nb-target:([\w-]+)-->/.exec(heading ? line : lines[i - 1] ?? "");
      result.push({
        start,
        anchor: heading ? start + line.replace(/\r$/, "").length : start,
        heading,
        id: tag?.[1],
        label: kind + " " + ++counts[kind],
        title: line.replace(/<!--nb-target:[\w-]+-->/, "").replace(/^#+\s+/, "").replace(/^!\[(.*?)\]\(.+?\)/, "$1").trim().slice(0, 100)
      });
    }
    return result;
  }
  var references = /((?:Chapter|Section|Figure|Table) \d+|Missing reference)<!--nb-ref:([\w-]+)-->/g;
  function indexTargets(items) {
    const index = /* @__PURE__ */ new Map();
    for (const item of items) {
      if (!item.id) continue;
      if (!index.has(item.id)) index.set(item.id, []);
      index.get(item.id).push(item);
    }
    return index;
  }
  function refreshReferences(text) {
    const index = indexTargets(targets(text));
    const changes = [];
    for (const m of prose(text).matchAll(references)) {
      const matches = index.get(m[2]);
      if (matches?.length > 1 || m[2].startsWith("book-")) continue;
      const insert = matches?.[0].label ?? "Missing reference";
      if (insert !== m[1]) changes.push({ from: m.index, to: m.index + m[1].length, insert });
    }
    return changes;
  }
  function prepareBook(chapters, front = "", back = "") {
    const counts = { Chapter: 0, Section: 0, Figure: 0, Table: 0 };
    const problems = [], warnings = [];
    const items = chapters.flatMap(({ id, text }) => targets(text, counts).map((item) => ({ ...item, file: id })));
    const index = indexTargets(items);
    for (const group of index.values()) {
      if (group.length > 1) problems.push("Duplicate reference target — " + group.map((t) => t.file + " · " + t.label + " " + t.title).join(" and "));
    }
    const pages = assemble(chapters, front, back).map((page) => {
      const visible = prose(page.text);
      const { definitions } = cardMarkdown(page.text);
      const where = (pos) => page.id + " · line " + visible.slice(0, pos).split("\n").length;
      for (const m of visible.matchAll(/\[\^([^\]\s]+)\](?!:)/g)) {
        if (!definitions.has(m[1])) problems.push(where(m.index) + " — undefined footnote " + m[1]);
      }
      for (const m of visible.matchAll(/\b(?:TODO|FIXME|TK)\b|\[\[.*?\]\]|<!--\s*(?:edit|query):/gi)) {
        if (m[0] === "tk") continue;
        warnings.push(where(m.index) + " — review " + m[0]);
      }
      const text = page.text.replace(references, (token, label, id, pos) => {
        if (visible[pos] === " ") return token;
        const hits = index.get(id.replace(/^book-/, ""));
        if (!hits) problems.push(where(pos) + " — unresolved " + label);
        return hits?.length === 1 ? hits[0].label : token;
      });
      const masked = prose(text);
      return { ...page, text: text.replace(/<!--nb-target:[\w-]+-->/g, (tag, pos) => masked[pos] === "<" ? "" : tag) };
    });
    return { pages, problems, warnings, items };
  }
  function referenceEdit(ref, at) {
    const id = ref.id ?? crypto.randomUUID();
    if (at === ref.start) throw new Error("Place the cursor in the text referring to this item.");
    const insert = ref.label + "<!--nb-ref:" + id + "-->";
    const tag = "<!--nb-target:" + id + "-->" + (ref.heading ? "" : "\n");
    const changes = [{ from: at, insert }];
    if (!ref.id) changes.push({ from: ref.anchor, insert: tag });
    return { changes: changes.sort((a, b) => a.from - b.from), caret: at + insert.length + (!ref.id && ref.anchor < at ? tag.length : 0) };
  }
  function revisions(current, earlier) {
    const body = (text) => text.slice(cardMarkdown(text).metadata.length);
    const split = (text) => body(text).match(/[^\n]*\n|[^\n]+$/g) ?? [];
    const a = split(current), b = split(earlier);
    const spans = [];
    let at = current.length - body(current).length;
    function emit(x, y, u, v, changed) {
      if (x === y && u === v) return;
      const left = a.slice(x, y).join(""), right = b.slice(u, v).join("");
      spans.push({ left, right, changed, from: at, to: at + left.length });
      at += left.length;
    }
    function divide(x, y, u, v, depth) {
      let start = x, old = u;
      while (x < y && u < v && a[x] === b[u]) {
        x++;
        u++;
      }
      emit(start, x, old, u, false);
      const end = y, last = v;
      while (x < y && u < v && a[y - 1] === b[v - 1]) {
        y--;
        v--;
      }
      let pivot = -1;
      if (x < y && u < v && depth < 20) {
        const unique = /* @__PURE__ */ new Map();
        for (let i = u; i < v; i++) if (b[i].trim()) unique.set(b[i], unique.has(b[i]) ? -1 : i);
        const seen = /* @__PURE__ */ new Set();
        const repeated = /* @__PURE__ */ new Set();
        for (let i = x; i < y; i++) {
          if (seen.has(a[i])) repeated.add(a[i]);
          seen.add(a[i]);
        }
        for (let i = x; i < y; i++) {
          if (unique.get(a[i]) >= 0 && !repeated.has(a[i]) && (pivot < 0 || Math.abs(2 * i - x - y) < Math.abs(2 * pivot - x - y))) pivot = i;
        }
        if (pivot >= 0) {
          const j = unique.get(a[pivot]);
          divide(x, pivot, u, j, depth + 1);
          emit(pivot, pivot + 1, j, j + 1, false);
          divide(pivot + 1, y, j + 1, v, depth + 1);
        }
      }
      if (pivot < 0) emit(x, y, u, v, true);
      emit(y, end, v, last, false);
    }
    divide(0, a.length, 0, b.length, 0);
    return spans;
  }
  return __toCommonJS(writers_workshop_exports);
})();
module.exports.onload = () => { if (!self.registerEditorProvider) throw Error('Update Notebauer to a build with editor provider support.'); self.registerEditorProvider(workshop); };
