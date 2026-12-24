// Mask code without moving the offsets used by editor transactions.
export function prose(text) {
  let fence;
  return text.replace(/^.*$/gm, line => {
    const mark = /^ {0,3}(\x60{3,}|~{3,})/.exec(line)?.[1];
    if (fence || mark) {
      if (!fence) fence = mark;
      else if (mark?.startsWith(fence) && line.trim() === mark) fence = null;
      return ' '.repeat(line.length);
    }
    return line.replace(/\x60+[^\x60]*?\x60+/g, match => ' '.repeat(match.length));
  });
}
