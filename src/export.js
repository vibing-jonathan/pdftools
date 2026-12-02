import {
  PDFDocument,
  rgb,
  pushGraphicsState,
  popGraphicsState,
  concatTransformationMatrix,
} from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist';
import { imageStore, wrapText, baselineOffset, pdfFontName, sanitizeText, hasUnsupportedChars } from './items.js';

// Compressed levels re-render every page as a JPEG at the given resolution
export const LEVELS = [
  { id: 'high', name: 'High', desc: 'Sharp, good for printing', dpi: 150, quality: 0.8 },
  { id: 'medium', name: 'Medium', desc: 'Good for screens and email', dpi: 110, quality: 0.7 },
  { id: 'low', name: 'Low', desc: 'Smallest file, readable on screen', dpi: 72, quality: 0.5 },
];

const MAX_SIDE = 4000; // cap canvas size for very large pages

export class Cancelled extends Error {}

// Lossless: copies the original page objects (keeps text, links, vector content),
// creates blank pages, and draws added text and images on top.
// Returns { bytes, lossyText } — lossyText is true when some characters had to be replaced.
export async function buildOriginal(pages, docs) {
  const out = await PDFDocument.create();
  const ctx = { out, fonts: new Map(), images: new Map(), lossyText: false };

  // Copy source pages, one copier per document so shared resources stay shared
  const neededByDoc = new Map();
  for (const p of pages) {
    if (p.docId == null) continue;
    if (!neededByDoc.has(p.docId)) neededByDoc.set(p.docId, new Set());
    neededByDoc.get(p.docId).add(p.index);
  }
  const copied = new Map();
  for (const [docId, indexSet] of neededByDoc) {
    const indices = [...indexSet];
    const src = await PDFDocument.load(docs.get(docId).bytes, { ignoreEncryption: true });
    const copies = await out.copyPages(src, indices);
    indices.forEach((idx, i) => copied.set(`${docId}:${idx}`, copies[i]));
  }

  for (const p of pages) {
    let page;
    let toPdf; // maps display space -> PDF user space
    if (p.docId == null) {
      page = out.addPage([p.width, p.height]);
      toPdf = [1, 0, 0, -1, 0, p.height];
    } else {
      page = out.addPage(copied.get(`${p.docId}:${p.index}`));
      if (p.items.length) {
        const src = await docs.get(p.docId).pdf.getPage(p.index + 1);
        toPdf = invert(src.getViewport({ scale: 1 }).transform);
      }
    }
    if (p.items.length) await drawPageItems(ctx, page, p.items, toPdf);
  }

  return { bytes: await out.save(), lossyText: ctx.lossyText };
}

async function drawPageItems(ctx, page, items, toPdf) {
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...toPdf));
  for (const it of items) {
    if (it.type === 'image') {
      const image = await getImage(ctx, it.imageId);
      if (!image) continue;
      // Local space: origin at the image's bottom-left, y up
      page.pushOperators(pushGraphicsState(), concatTransformationMatrix(1, 0, 0, -1, it.x, it.y + it.h));
      page.drawImage(image, { x: 0, y: 0, width: it.w, height: it.h });
      page.pushOperators(popGraphicsState());
    } else if (it.type === 'text' && it.text.trim()) {
      const font = await getFont(ctx, pdfFontName(it));
      if (hasUnsupportedChars(it.text)) ctx.lossyText = true;
      const text = sanitizeText(it.text);
      const color = hexToRgb(it.color);
      const measure = (s) => font.widthOfTextAtSize(s, it.size);
      // Local space: origin at the box's top-left, y up (so lines go to negative y)
      page.pushOperators(pushGraphicsState(), concatTransformationMatrix(1, 0, 0, -1, it.x, it.y));
      wrapText(text, it.w, measure).forEach((line, i) => {
        if (!line) return;
        const lw = measure(line);
        const x = it.align === 'center' ? (it.w - lw) / 2 : it.align === 'right' ? it.w - lw : 0;
        const y = -baselineOffset(it, i);
        page.drawText(line, { x, y, size: it.size, font, color });
        if (it.underline) {
          const uy = y - it.size * 0.11;
          page.drawLine({ start: { x, y: uy }, end: { x: x + lw, y: uy }, thickness: it.size * 0.07, color });
        }
      });
      page.pushOperators(popGraphicsState());
    }
  }
  page.pushOperators(popGraphicsState());
}

async function getFont(ctx, name) {
  if (!ctx.fonts.has(name)) ctx.fonts.set(name, await ctx.out.embedFont(name));
  return ctx.fonts.get(name);
}

async function getImage(ctx, id) {
  if (!ctx.images.has(id)) {
    const entry = imageStore.get(id);
    if (!entry) return null;
    const img = entry.mime === 'image/png' ? await ctx.out.embedPng(entry.bytes) : await ctx.out.embedJpg(entry.bytes);
    ctx.images.set(id, img);
  }
  return ctx.images.get(id);
}

function invert([a, b, c, d, e, f]) {
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

// Renders each page of the lossless PDF once at the highest resolution, then
// downsamples for lower levels. Returns { [levelId]: Uint8Array }.
export async function buildCompressed(originalBytes, { onProgress, isCancelled }) {
  const pdf = await pdfjs.getDocument({ data: originalBytes.slice() }).promise;
  try {
    const outs = await Promise.all(LEVELS.map(() => PDFDocument.create()));
    const maxDpi = Math.max(...LEVELS.map((l) => l.dpi));

    for (let n = 0; n < pdf.numPages; n++) {
      if (isCancelled()) throw new Cancelled();
      const page = await pdf.getPage(n + 1);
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
      onProgress(n + 1, pdf.numPages);
    }

    const result = {};
    for (let i = 0; i < LEVELS.length; i++) {
      if (isCancelled()) throw new Cancelled();
      result[LEVELS[i].id] = await outs[i].save();
    }
    return result;
  } finally {
    pdf.destroy();
  }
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
