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
      for (let key2 of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key2) && key2 !== except)
          __defProp(to, key2, { get: () => from[key2], enumerable: !(desc = __getOwnPropDesc(from, key2)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/zotero-highlights.js
  var zotero_highlights_exports = {};
  __export(zotero_highlights_exports, {
    compose: () => compose,
    prepare: () => prepare
  });
  var key = (value) => typeof value === "string" && /^[A-Za-z0-9]{1,32}$/.test(value);
  var clean = (value) => typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  var escape = (value) => clean(value).replace(/[\\_*<>~$\x60[\]|#=!%]/g, "\\$&").replace(/^([-+])(?= )/, "\\$1").replace(/^(\d{1,9})([.)])(?= )/, "$1\\$2");
  function scope(source) {
    if (!key(source.key) || !key(source.attachment) || !(source.library === "personal" || /^\d+$/.test(source.library))) {
      throw Error("Choose a Zotero attachment.");
    }
    return (source.library === "personal" ? "library" : "groups/" + source.library) + "/items/";
  }
  function prepare(items, source, raw) {
    const path = scope(source) + source.attachment;
    const linked = /* @__PURE__ */ new Set();
    for (const match of raw.matchAll(/zotero:\/\/open(?:-pdf)?\/([^?\s)]+)\?([^\s)]+)/gi)) {
      if (match[1] !== path) continue;
      const id = /(?:^|&)annotation=([A-Za-z0-9]+)(?:&|$)/.exec(match[2])?.[1];
      if (id) linked.add(id);
    }
    const rows = /* @__PURE__ */ new Map();
    for (const item of items) {
      const data = item?.data;
      if (!data || item.deleted || data.deleted || data.itemType !== "annotation" || data.parentItem !== source.attachment || !["highlight", "underline"].includes(data.annotationType)) continue;
      const id = data.key || item.key;
      const text = clean(data.annotationText);
      if (!key(id) || !text || rows.has(id)) continue;
      let position;
      try {
        position = JSON.parse(data.annotationPosition);
      } catch {
      }
      const index = position?.pageIndex;
      const page = Number.isSafeInteger(index) && index >= 0 ? index + 1 : null;
      const label = clean(data.annotationPageLabel) || String(page || "Passage");
      const tags = (data.tags || []).map((tag) => clean(tag?.tag)).filter(Boolean);
      rows.set(id, {
        id,
        page,
        label,
        text,
        tags,
        note: clean(data.annotationComment),
        color: /^#[a-f0-9]{6}$/i.test(data.annotationColor) ? data.annotationColor : "",
        sort: clean(data.annotationSortIndex),
        imported: linked.has(id)
      });
    }
    return [...rows.values()].sort((a, b) => (a.page ?? Infinity) - (b.page ?? Infinity) || a.sort.localeCompare(b.sort));
  }
  function compose(rows, source, options) {
    const path = scope(source);
    const cite = clean(source.cite || source.title).replace(/\.$/, "").replace(/[\[\]\\]/g, "\\$&");
    const item = "[" + cite + "](zotero://select/" + path + source.key + ")";
    return rows.map((row) => {
      const page = options.reader ? /^[1-9]\d*$/.test(row.label) ? row.label : null : row.page;
      const uri = (options.reader ? "zotero://open-pdf/" : "zotero://open/") + path + source.attachment + "?" + (page ? "page=" + page + "&" : "") + "annotation=" + row.id;
      const location = "[" + escape(row.label) + "](" + uri + ")";
      const pieces = ["> " + escape(row.text)];
      if (options.comments && row.note) pieces.push("**Note** — " + escape(row.note));
      if (options.tags && row.tags.length) pieces.push("**Tags** — " + row.tags.map(escape).join(" · "));
      pieces.push("Source: " + item + ", " + location + ".");
      return pieces.join("\n\n");
    }).join("\n\n");
  }
  return __toCommonJS(zotero_highlights_exports);
})();
module.exports.onload = () => { if (!self.registerEditorProvider) throw Error('Update Notebauer to a build with editor provider support.'); self.registerEditorProvider(workshop); };
