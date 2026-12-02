import { PDFDocument } from 'pdf-lib';

// Compressed levels re-render every page as a JPEG at the given resolution
export const LEVELS = [
  { id: 'high', name: 'High', desc: 'Sharp, good for printing', dpi: 150, quality: 0.8 },
  { id: 'medium', name: 'Medium', desc: 'Good for screens and email', dpi: 110, quality: 0.7 },
  { id: 'low', name: 'Low', desc: 'Smallest file, readable on screen', dpi: 72, quality: 0.5 },
];

const MAX_SIDE = 4000; // cap canvas size for very large pages

export class Cancelled extends Error {}

// Lossless: copies the original page objects (keeps text, links, vector content)
export async function buildOriginal(pages, docs) {
  const out = await PDFDocument.create();

  const neededByDoc = new Map();
  for (const p of pages) {
    if (!neededByDoc.has(p.docId)) neededByDoc.set(p.docId, []);
    neededByDoc.get(p.docId).push(p.index);
  }
  const copied = new Map();
  for (const [docId, indices] of neededByDoc) {
    const src = await PDFDocument.load(docs.get(docId).bytes, { ignoreEncryption: true });
    const copies = await out.copyPages(src, indices);
    indices.forEach((idx, i) => copied.set(`${docId}:${idx}`, copies[i]));
  }
  for (const p of pages) out.addPage(copied.get(p.key));

  return out.save();
}

// Renders each page once at the highest resolution, then downsamples for lower levels.
// Returns { [levelId]: Uint8Array }.
export async function buildCompressed(pages, docs, { onProgress, isCancelled }) {
  const outs = await Promise.all(LEVELS.map(() => PDFDocument.create()));
  const maxDpi = Math.max(...LEVELS.map((l) => l.dpi));

  for (let n = 0; n < pages.length; n++) {
    if (isCancelled()) throw new Cancelled();
    const { docId, index } = pages[n];
    const page = await docs.get(docId).pdf.getPage(index + 1);
    const size = page.getViewport({ scale: 1 }); // in PDF points, rotation applied

    const scale = Math.min(maxDpi / 72, MAX_SIDE / Math.max(size.width, size.height));
    const viewport = page.getViewport({ scale });
    const master = makeCanvas(viewport.width, viewport.height);
    await page.render({
      canvasContext: master.getContext('2d'),
      viewport,
      background: 'rgb(255,255,255)',
    }).promise;

    for (let i = 0; i < LEVELS.length; i++) {
      const level = LEVELS[i];
      const ratio = Math.min(1, level.dpi / maxDpi);
      const canvas = ratio === 1 ? master : downscale(master, ratio);
      const jpg = await toJpeg(canvas, level.quality);
      const image = await outs[i].embedJpg(jpg);
      outs[i].addPage([size.width, size.height]).drawImage(image, {
        x: 0,
        y: 0,
        width: size.width,
        height: size.height,
      });
    }
    page.cleanup();
    onProgress(n + 1, pages.length);
  }

  const result = {};
  for (let i = 0; i < LEVELS.length; i++) {
    if (isCancelled()) throw new Cancelled();
    result[LEVELS[i].id] = await outs[i].save();
  }
  return result;
}

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(w));
  canvas.height = Math.max(1, Math.floor(h));
  return canvas;
}

function downscale(src, ratio) {
  const canvas = makeCanvas(src.width * ratio, src.height * ratio);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function toJpeg(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? blob.arrayBuffer().then((b) => resolve(new Uint8Array(b))) : reject(new Error('JPEG encode failed'))),
      'image/jpeg',
      quality,
    );
  });
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}
