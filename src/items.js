// Shared model for page content (text boxes and images) used by the editor,
// the thumbnails and the PDF export.
//
// Coordinates are PDF points in "display space": origin at the top-left of the
// page as it is shown (rotation applied), y pointing down.

export const PAGE_SIZES = [
  { id: 'a4', name: 'A4', width: 595.28, height: 841.89 },
  { id: 'letter', name: 'Letter', width: 612, height: 792 },
  { id: 'legal', name: 'Legal', width: 612, height: 1008 },
  { id: 'a5', name: 'A5', width: 419.53, height: 595.28 },
];

export const LINE_HEIGHT = 1.2;

// Standard PDF fonts, mapped to their metric-compatible system fonts for display
export const FONTS = {
  sans: {
    label: 'Sans',
    css: 'Helvetica, Arial, "Liberation Sans", sans-serif',
    pdf: ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique'],
  },
  serif: {
    label: 'Serif',
    css: '"Times New Roman", Times, "Liberation Serif", serif',
    pdf: ['Times-Roman', 'Times-Bold', 'Times-Italic', 'Times-BoldItalic'],
  },
  mono: {
    label: 'Mono',
    css: '"Courier New", Courier, "Liberation Mono", monospace',
    pdf: ['Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique'],
  },
};

export const pdfFontName = (item) => FONTS[item.font].pdf[(item.bold ? 1 : 0) + (item.italic ? 2 : 0)];

export const cssFont = (item, sizePx) =>
  `${item.italic ? 'italic ' : ''}${item.bold ? 'bold ' : ''}${sizePx}px ${FONTS[item.font].css}`;

let nextItemId = 1;
export const newItemId = () => `i${nextItemId++}`;

export const cloneItems = (items) => items.map((it) => ({ ...it }));

/* ---------- Text ---------- */

// The standard PDF fonts only cover WinAnsi (Latin-1 plus a few extras)
const WIN_ANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
export function isEncodable(ch) {
  const c = ch.codePointAt(0);
  return (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || WIN_ANSI_EXTRA.includes(ch);
}

export function hasUnsupportedChars(text) {
  for (const ch of text) if (ch !== '\n' && ch !== '\t' && !isEncodable(ch)) return true;
  return false;
}

export function sanitizeText(text) {
  let out = '';
  for (const ch of text) out += ch === '\n' ? ch : ch === '\t' ? '    ' : isEncodable(ch) ? ch : '?';
  return out;
}

// Greedy line breaking that mimics `white-space: pre-wrap; overflow-wrap: break-word`
export function wrapText(text, maxWidth, measure) {
  const lines = [];
  for (const para of text.split('\n')) {
    if (!para) {
      lines.push('');
      continue;
    }
    let line = '';
    for (const token of para.split(/(?<=\s)(?=\S)/)) {
      const candidate = line + token;
      if (measure(candidate.trimEnd()) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line.trimEnd());
      line = '';
      // A single word wider than the box gets broken by characters
      for (const ch of token) {
        if (line && measure((line + ch).trimEnd()) > maxWidth) {
          lines.push(line.trimEnd());
          line = '';
        }
        line += ch;
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

// Ascent/descent as the browser uses them for line layout (fractions of the font size)
const metricsCache = new Map();
let measureCtx;
function ctx2d() {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  return measureCtx;
}

export function fontMetrics(item) {
  const key = `${item.font}|${item.bold}|${item.italic}`;
  let m = metricsCache.get(key);
  if (!m) {
    const ctx = ctx2d();
    ctx.font = cssFont(item, 100);
    const t = ctx.measureText('Hg');
    const ascent = (t.fontBoundingBoxAscent ?? 90) / 100;
    const descent = (t.fontBoundingBoxDescent ?? 22) / 100;
    m = { ascent, descent };
    metricsCache.set(key, m);
  }
  return m;
}

// Distance from the top of line `i` to its baseline, in points
export function baselineOffset(item, i) {
  const { ascent, descent } = fontMetrics(item);
  const lh = item.size * LINE_HEIGHT;
  return i * lh + (lh - (ascent + descent) * item.size) / 2 + ascent * item.size;
}

export function textHeight(item, lineCount) {
  return Math.max(1, lineCount) * item.size * LINE_HEIGHT;
}

/* ---------- Images ---------- */

// id -> { id, bytes, mime: 'image/png' | 'image/jpeg', url, width, height, img }
export const imageStore = new Map();
let nextImageId = 1;

export async function loadImage(file) {
  let bytes = new Uint8Array(await file.arrayBuffer());
  let mime = sniffImage(bytes);
  // Re-encode anything pdf-lib can't embed directly, and JPEGs whose EXIF
  // orientation would otherwise be ignored in the PDF
  if (!mime || (mime === 'image/jpeg' && jpegOrientation(bytes) !== 1)) {
    const target = mime === 'image/jpeg' ? 'image/jpeg' : 'image/png';
    bytes = await reencode(new Blob([bytes], { type: file.type }), target);
    mime = target;
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('Unsupported image');
  }
  const entry = {
    id: `img${nextImageId++}`,
    bytes,
    mime,
    url,
    width: img.naturalWidth,
    height: img.naturalHeight,
    img,
  };
  imageStore.set(entry.id, entry);
  return entry;
}

export function clearImages() {
  for (const e of imageStore.values()) URL.revokeObjectURL(e.url);
  imageStore.clear();
}

function sniffImage(b) {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  return null;
}

async function reencode(blob, mime) {
  let source;
  try {
    source = await createImageBitmap(blob); // applies EXIF orientation
  } catch {
    // e.g. SVG, which createImageBitmap may refuse
    source = new Image();
    source.src = URL.createObjectURL(blob);
    await source.decode();
  }
  const w = source.width || 1;
  const h = source.height || 1;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (mime === 'image/jpeg') {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(source, 0, 0);
  if (source.close) source.close();
  else URL.revokeObjectURL(source.src);
  const out = await new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Encode failed'))), mime, 0.92),
  );
  return new Uint8Array(await out.arrayBuffer());
}

function jpegOrientation(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = 2;
  while (off + 10 < v.byteLength) {
    const marker = v.getUint16(off);
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break; // not a marker / start of scan
    const len = v.getUint16(off + 2);
    if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) {
      const tiff = off + 10;
      const little = v.getUint16(tiff) === 0x4949;
      const ifd = tiff + v.getUint32(tiff + 4, little);
      if (ifd + 2 > v.byteLength) return 1;
      const n = v.getUint16(ifd, little);
      for (let i = 0; i < n; i++) {
        const e = ifd + 2 + i * 12;
        if (e + 12 > v.byteLength) break;
        if (v.getUint16(e, little) === 0x0112) return v.getUint16(e + 8, little);
      }
      return 1;
    }
    off += 2 + len;
  }
  return 1;
}

// Initial size for a newly placed image: its size at 96 DPI, shrunk to fit the page
export function initialImageBox(entry, pageW, pageH) {
  const margin = 36;
  let w = (entry.width * 72) / 96;
  let h = (entry.height * 72) / 96;
  const fit = Math.min(1, (pageW - margin * 2) / w, (pageH - margin * 2) / h);
  w *= fit;
  h *= fit;
  return { x: (pageW - w) / 2, y: (pageH - h) / 2, w, h };
}

/* ---------- Canvas drawing (thumbnails) ---------- */

export function drawItems(ctx, items, scale) {
  for (const it of items) {
    if (it.type === 'image') {
      const entry = imageStore.get(it.imageId);
      if (entry) ctx.drawImage(entry.img, it.x * scale, it.y * scale, it.w * scale, it.h * scale);
    } else if (it.type === 'text') {
      drawText(ctx, it, scale);
    }
  }
}

function drawText(ctx, it, scale) {
  ctx.save();
  ctx.font = cssFont(it, it.size * scale);
  ctx.fillStyle = it.color;
  ctx.strokeStyle = it.color;
  ctx.textBaseline = 'alphabetic';
  const measure = (s) => ctx.measureText(s).width;
  const w = it.w * scale;
  const lines = wrapText(it.text, w, measure);
  lines.forEach((line, i) => {
    const lw = measure(line);
    const x = it.x * scale + (it.align === 'center' ? (w - lw) / 2 : it.align === 'right' ? w - lw : 0);
    const y = (it.y + baselineOffset(it, i)) * scale;
    ctx.fillText(line, x, y);
    if (it.underline && lw > 0) {
      ctx.lineWidth = Math.max(0.5, it.size * 0.07 * scale);
      ctx.beginPath();
      ctx.moveTo(x, y + it.size * 0.11 * scale);
      ctx.lineTo(x + lw, y + it.size * 0.11 * scale);
      ctx.stroke();
    }
  });
  ctx.restore();
}
