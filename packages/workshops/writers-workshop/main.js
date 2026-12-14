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
    referenceEdit: () => referenceEdit,
    refreshReferences: () => refreshReferences,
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
  function targets(text) {
    const counts = { Chapter: 0, Section: 0, Figure: 0, Table: 0 };
    const { metadata } = cardMarkdown(text);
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
        anchor: heading ? start + line.length : start,
        heading,
        id: tag?.[1],
        label: kind + " " + ++counts[kind],
        title: line.replace(/<!--nb-target:[\w-]+-->/, "").replace(/^#+\s+/, "").replace(/^!\[(.*?)\]\(.+?\)/, "$1").trim().slice(0, 100)
      });
    }
    return result;
  }
  function refreshReferences(text) {
    const labels = new Map(targets(text).filter((t) => t.id).map((t) => [t.id, t.label]));
    const changes = [];
    for (const m of prose(text).matchAll(/((?:Chapter|Section|Figure|Table) \d+|Missing reference)<!--nb-ref:([\w-]+)-->/g)) {
      const insert = labels.get(m[2]) ?? "Missing reference";
      if (insert !== m[1]) changes.push({ from: m.index, to: m.index + m[1].length, insert });
    }
    return changes;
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
  return __toCommonJS(writers_workshop_exports);
})();
module.exports.onload = () => { if (!self.registerEditorProvider) throw Error('Update Notebauer to a build with editor provider support.'); self.registerEditorProvider(workshop); };
