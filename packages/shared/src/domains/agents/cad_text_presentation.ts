/** CAD text decoding and layout shared by drawing previews. */
export function cadDisplayText(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]!;
    if (c === "%" && raw[i + 1] === "%" && i + 2 < raw.length) {
      const code = raw[i + 2]!.toLowerCase();
      // Consume each escape once, so an escaped percent cannot introduce
      // another formatting command in the resulting display text.
      const symbol = ({ d: "°", p: "±", c: "⌀", "%": "%" } as Record<string, string>)[code];
      if (symbol !== undefined || code === "u" || code === "o") {
        out += symbol ?? "";
        i += 2;
        continue;
      }
    }
    if ((c === "{" || c === "}") && /\\[fFAaCcHhWwTtQqpSLOK]/.test(raw)) continue;
    if (c !== "\\" || i + 1 === raw.length) { out += c; continue; }
    const code = raw[++i]!;
    if (code === "\\" || code === "{" || code === "}") { out += code; continue; }
    if (code === "P" || code === "X") { out += "\n"; continue; }
    if (code === "~") { out += "\u00a0"; continue; }
    if ("LlOoKk".includes(code)) continue;
    if (code === "U" && raw[i + 1] === "+" && /^[0-9a-f]{4}$/i.test(raw.slice(i + 2, i + 6))) {
      out += String.fromCharCode(parseInt(raw.slice(i + 2, i + 6), 16)); i += 5; continue;
    }
    if ("fFAaCcHhWwTtQqpS".includes(code)) {
      const end = raw.indexOf(";", i + 1);
      if (end >= 0 && !/[\\{}]/.test(raw.slice(i + 1, end))) {
        if (code === "S") out += raw.slice(i + 1, end).replace(/[\^#]/g, "/");
        i = end; continue;
      }
    }
    // Unknown or malformed commands remain visible instead of deleting engineering text.
    out += "\\" + code;
  }
  return out;
}

export type CadTextEncoding = 'dxf' | 'literal';
export function cadTextLines(raw: string, encoding: CadTextEncoding = 'dxf'): string[] { return (encoding === 'literal' ? raw : cadDisplayText(raw)).split(/\r?\n/); }

export function cadTextLayout(primitive: unknown[], measure: (text: string) => number, encoding: CadTextEncoding = 'dxf', measureIsMonotonic = false) {
  const height = Number(primitive[4]), factor = Number(primitive[8]);
  const widthFactor = Number.isFinite(factor) && factor > 0 ? factor : 1;
  const referenceWidth = Number(primitive[9]) > 0 ? Number(primitive[9]) : 0;
  const attachment = Number(primitive[10]) || 0;
  const lines: string[] = [];
  for (const paragraph of cadTextLines(String(primitive[3]), encoding)) {
    if (!referenceWidth || measureIsMonotonic && measure(paragraph) * widthFactor <= referenceWidth) { lines.push(paragraph); continue; }
    let line = "";
    for (const character of Array.from(paragraph)) {
      if (line && measure(line + character) * widthFactor > referenceWidth) { lines.push(line); line = ""; }
      line += character;
    }
    lines.push(line);
  }
  const width = Math.max(0, ...lines.map(measure)) * widthFactor;
  const halign = Number(primitive[6]) || 0, valign = Number(primitive[7]) || 0;
  let offsetX = halign === 2 ? -width : halign ? -width / 2 : 0;
  let offsetY = valign === 3 ? -height : valign === 2 || halign === 4 ? -height * .35 : 0;
  if (attachment >= 1 && attachment <= 9) {
    const column = (attachment - 1) % 3, row = Math.floor((attachment - 1) / 3);
    offsetX = -column * (referenceWidth || width) / 2;
    offsetY = height * .8 - row * height * (1 + 1.3 * (lines.length - 1)) / 2;
  }
  return { lines, widthFactor, offsetX, offsetY, lineHeight: height * 1.3 };
}

export function cadTextBox(primitive: unknown[], encoding: CadTextEncoding = 'dxf'): [number, number, number, number] {
  const x = Number(primitive[1]), y = Number(primitive[2]), height = Number(primitive[4]);
  const layout = cadTextLayout(primitive, text => Array.from(text).length * height, encoding, encoding === 'literal');
  // MTEXT reference width controls wrapping/attachment, not visible ink extent.
  // Including an oversized empty text box makes fit-to-drawing shrink all geometry.
  const width = Math.max(...layout.lines.map(line => Array.from(line).length * height * layout.widthFactor), height);
  const lower = -layout.offsetY - layout.lineHeight * (layout.lines.length - 1) - height * .25;
  const upper = -layout.offsetY + height;
  return [x + layout.offsetX, y + lower, x + layout.offsetX + width, y + upper];
}
