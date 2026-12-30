const heading = /^#{1,3}\s+(.+)/, bullet = /^\s*[-*•]\s+(.+)/;
export type TextPart = { heading: string } | { list: string[] } | { text: string };

/** Job texts: blank lines make paragraphs, "- " makes a list and "# " a heading. Everything else stays as typed. */
export function textParts(text: string) {
  const parts: TextPart[] = [];
  let lines: string[] = [], items: string[] = [];
  const flush = () => {
    if (lines.length) parts.push({ text: lines.join("\n") });
    if (items.length) parts.push({ list: items });
    lines = []; items = [];
  };
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const title = heading.exec(line), item = bullet.exec(line);
    if (title) { flush(); parts.push({ heading: title[1] }); }
    else if (item) { if (lines.length) flush(); items.push(item[1]); }
    else if (!line.trim()) flush();
    else { if (items.length) flush(); lines.push(line); }
  }
  flush();
  return parts;
}
