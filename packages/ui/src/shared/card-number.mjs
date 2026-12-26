const filenamePatterns = [
  /^((?:\d{12}|\d{8}|\d{2}-\d{2}-\d{2}(?:-\d{4})?)(?:-\d{2,})?(?:[a-z]+\d*)*)(?=$|[ _-])/i,
  /^(\d+(?:[a-z]+\d*)*)(?=$|[ _-])/i,
  /^((?:AFF|NEG|DEF)-\d+(?:[a-z]+\d*)*(?:-(?:OB|EV|AR|RE|NT)-\d+(?:[a-z]+\d*)*)*)(?=$|[ _-])/i,
];

export function cardID(id, metadata) {
  const value = /^card_id:[ \t]*(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^#'"\r\n]+?))[ \t]*(?:#[^\r\n]*)?$/m.exec(metadata);
  if (value) return (value[1] ?? value[2] ?? value[3]).trim();
  const name = id.split('/').at(-1).slice(0, -3);
  return filenamePatterns.map(pattern => pattern.exec(name)?.[1]).find(Boolean) ?? null;
}
