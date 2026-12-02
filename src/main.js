import './style.css';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import Sortable from 'sortablejs';
import { LEVELS, Cancelled, buildOriginal, buildCompressed, formatBytes } from './export.js';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const COLORS = ['#4f46e5', '#0891b2', '#16a34a', '#d97706', '#db2777', '#7c3aed', '#dc2626', '#0d9488'];
const THUMB_W = 160;
const THUMB_H = 208;

const $ = (id) => document.getElementById(id);
const els = {
  dropzone: $('dropzone'),
  workspace: $('workspace'),
  grid: $('grid'),
  files: $('files'),
  input: $('file-input'),
  add: $('add-btn'),
  clear: $('clear-btn'),
  exportBtn: $('export-btn'),
  status: $('status'),
  toast: $('toast'),
  overlay: $('drop-overlay'),
  dialog: $('export-dialog'),
  dialogSub: $('export-sub'),
  options: $('export-options'),
  progress: $('export-progress'),
  download: $('export-download'),
  cancel: $('export-cancel'),
};

// Loaded source files: id -> { id, name, bytes, pdf (pdf.js doc), color, pageCount }
const docs = new Map();
// Current output order: [{ key, docId, index }]
let pages = [];
// Page DOM elements, cached so thumbnails are only rendered once
const pageEls = new Map();
const selected = new Set();
let anchorKey = null;
let undoSnapshot = null;
let nextDocId = 1;

/* ---------- Loading ---------- */

async function addFiles(fileList) {
  const files = [...fileList].filter(
    (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
  );
  if (!files.length) {
    showToast('Only PDF files are supported');
    return;
  }

  setBusy(true, 'Loading…');
  const failed = [];
  for (const file of files) {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      // pdf.js transfers the buffer it is given, so hand it a copy
      const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
      const id = nextDocId++;
      const doc = {
        id,
        name: file.name,
        bytes,
        pdf,
        color: COLORS[(id - 1) % COLORS.length],
        pageCount: pdf.numPages,
      };
      docs.set(id, doc);
      for (let i = 0; i < pdf.numPages; i++) {
        pages.push({ key: `${id}:${i}`, docId: id, index: i });
      }
    } catch (err) {
      console.error(err);
      failed.push(file.name);
    }
  }
  setBusy(false);
  if (failed.length) showToast(`Couldn't open ${failed.join(', ')}`);
  render();
}

/* ---------- Rendering ---------- */

const thumbObserver = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      thumbObserver.unobserve(entry.target);
      renderThumb(entry.target);
    }
  },
  { rootMargin: '400px' },
);

async function renderThumb(el) {
  const { docId, index } = el._page;
  const doc = docs.get(docId);
  try {
    const page = await doc.pdf.getPage(index + 1);
    const base = page.getViewport({ scale: 1 });
    const dpr = window.devicePixelRatio || 1;
    const fit = Math.min(THUMB_W / base.width, THUMB_H / base.height);
    const viewport = page.getViewport({ scale: fit * dpr });

    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    el.querySelector('.thumb').replaceChildren(canvas);
  } catch (err) {
    console.error(err);
    el.querySelector('.thumb').textContent = 'Preview unavailable';
  }
}

function createPageEl(p) {
  const doc = docs.get(p.docId);
  const el = document.createElement('div');
  el.className = 'page';
  el.dataset.key = p.key;
  el.title = `${doc.name} — page ${p.index + 1}`;
  el._page = p;
  el.innerHTML = `
    <div class="thumb"><div class="placeholder"></div></div>
    <div class="meta"><span class="dot" style="background:${doc.color}"></span><span class="label"></span></div>
    <button class="remove" aria-label="Remove page" title="Remove page">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
    </button>`;
  thumbObserver.observe(el);
  return el;
}

function getPageEl(p) {
  let el = pageEls.get(p.key);
  if (!el) {
    el = createPageEl(p);
    pageEls.set(p.key, el);
  }
  return el;
}

function render() {
  const hasPages = pages.length > 0;
  els.dropzone.hidden = hasPages;
  els.workspace.hidden = !hasPages;
  els.add.hidden = els.clear.hidden = els.exportBtn.hidden = !hasPages;

  // Drop selection entries for pages that no longer exist
  const live = new Set(pages.map((p) => p.key));
  for (const key of selected) if (!live.has(key)) selected.delete(key);

  els.grid.replaceChildren(
    ...pages.map((p, i) => {
      const el = getPageEl(p);
      el.classList.toggle('selected', selected.has(p.key));
      el.querySelector('.label').textContent = `${i + 1}`;
      return el;
    }),
  );

  renderFileChips();
  updateStatus();
}

function renderFileChips() {
  const counts = new Map();
  for (const p of pages) counts.set(p.docId, (counts.get(p.docId) || 0) + 1);

  els.files.replaceChildren(
    ...[...docs.values()]
      .filter((d) => counts.has(d.id))
      .map((d) => {
        const n = counts.get(d.id);
        const chip = document.createElement('div');
        chip.className = 'chip';
        chip.title = d.name;
        chip.innerHTML = `
          <span class="dot" style="background:${d.color}"></span>
          <span class="name"></span>
          <span class="count">${n === d.pageCount ? n : `${n}/${d.pageCount}`} p</span>
          <button aria-label="Remove file" title="Remove all pages from this file">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>`;
        chip.querySelector('.name').textContent = d.name;
        chip.querySelector('button').onclick = () => {
          removePages((p) => p.docId === d.id, `Removed ${d.name}`);
        };
        return chip;
      }),
  );
}

function updateStatus() {
  if (!pages.length) {
    els.status.textContent = '';
    return;
  }
  const s = selected.size;
  els.status.textContent = s
    ? `${s} selected`
    : `${pages.length} page${pages.length === 1 ? '' : 's'}`;
}

function setBusy(busy, label) {
  els.exportBtn.disabled = busy;
  els.add.disabled = busy;
  if (busy) els.status.textContent = label;
  else updateStatus();
}

/* ---------- Editing ---------- */

function removePages(predicate, message) {
  const before = pages;
  const after = pages.filter((p) => !predicate(p));
  const removed = before.length - after.length;
  if (!removed) return;
  undoSnapshot = before;
  pages = after;
  render();
  showToast(message || `Removed ${removed} page${removed === 1 ? '' : 's'}`, {
    label: 'Undo',
    onClick: undo,
  });
}

function undo() {
  if (!undoSnapshot) return;
  pages = undoSnapshot;
  undoSnapshot = null;
  hideToast();
  render();
}

function toggleSelect(key, { range, additive }) {
  if (range && anchorKey) {
    const keys = pages.map((p) => p.key);
    const a = keys.indexOf(anchorKey);
    const b = keys.indexOf(key);
    if (a !== -1 && b !== -1) {
      if (!additive) selected.clear();
      const [lo, hi] = a < b ? [a, b] : [b, a];
      for (let i = lo; i <= hi; i++) selected.add(keys[i]);
    }
  } else if (additive) {
    selected.has(key) ? selected.delete(key) : selected.add(key);
    anchorKey = key;
  } else {
    const only = selected.size === 1 && selected.has(key);
    selected.clear();
    if (!only) selected.add(key);
    anchorKey = key;
  }
  render();
}

Sortable.create(els.grid, {
  animation: 180,
  ghostClass: 'sortable-ghost',
  dragClass: 'sortable-drag',
  filter: '.remove',
  preventOnFilter: false,
  onEnd() {
    const byKey = new Map(pages.map((p) => [p.key, p]));
    pages = [...els.grid.children].map((el) => byKey.get(el.dataset.key));
    render();
  },
});

els.grid.addEventListener('click', (e) => {
  const pageEl = e.target.closest('.page');
  if (!pageEl) {
    if (selected.size) {
      selected.clear();
      render();
    }
    return;
  }
  const key = pageEl.dataset.key;
  if (e.target.closest('.remove')) {
    // Removing a selected page removes the whole selection
    if (selected.has(key) && selected.size > 1) {
      const keys = new Set(selected);
      removePages((p) => keys.has(p.key));
    } else {
      removePages((p) => p.key === key, 'Page removed');
    }
    return;
  }
  toggleSelect(key, { range: e.shiftKey, additive: e.ctrlKey || e.metaKey });
});

/* ---------- Export ---------- */

const QUALITIES = [
  { id: 'original', name: 'Original', desc: 'Lossless — keeps selectable text and links' },
  ...LEVELS,
];

// Builds every quality for the current page order. A finished job stays cached
// until the page order changes, so reopening the dialog is instant.
let exportJob = null;

const pagesSignature = () => pages.map((p) => p.key).join('|');

function startExportJob() {
  const snapshot = pages.slice();
  const job = { sig: pagesSignature(), bytes: {}, errors: {}, done: 0, total: snapshot.length, finished: false, cancelled: false };

  (async () => {
    try {
      job.bytes.original = await buildOriginal(snapshot, docs);
    } catch (err) {
      console.error(err);
      job.errors.original = true;
    }
    updateExportDialog();
    try {
      Object.assign(
        job.bytes,
        await buildCompressed(snapshot, docs, {
          onProgress: (done) => {
            job.done = done;
            updateExportDialog();
          },
          isCancelled: () => job.cancelled,
        }),
      );
    } catch (err) {
      if (err instanceof Cancelled) return;
      console.error(err);
      for (const l of LEVELS) job.errors[l.id] = true;
    }
    job.finished = true;
    updateExportDialog();
  })();

  return job;
}

function cancelExportJob() {
  if (exportJob && !exportJob.finished) {
    exportJob.cancelled = true;
    exportJob = null;
  }
}

function openExportDialog() {
  if (!pages.length) return;
  if (!exportJob || exportJob.sig !== pagesSignature()) {
    cancelExportJob();
    exportJob = startExportJob();
  }

  els.dialogSub.textContent = `${pages.length} page${pages.length === 1 ? '' : 's'} · choose a quality`;
  els.options.replaceChildren(
    ...QUALITIES.map((q, i) => {
      const label = document.createElement('label');
      label.className = 'option';
      label.innerHTML = `
        <input type="radio" name="quality" value="${q.id}" ${i === 0 ? 'checked' : ''} />
        <div class="text"><div class="name">${q.name}</div><div class="desc">${q.desc}</div></div>
        <div class="size" data-size="${q.id}"></div>`;
      return label;
    }),
  );
  updateExportDialog();
  els.dialog.showModal();
}

function selectedQuality() {
  return els.options.querySelector('input:checked')?.value ?? 'original';
}

function updateExportDialog() {
  const job = exportJob;
  if (!els.dialog.open || !job) return;

  const original = job.bytes.original?.length;
  for (const q of QUALITIES) {
    const cell = els.options.querySelector(`[data-size="${q.id}"]`);
    const bytes = job.bytes[q.id];
    if (bytes) {
      let delta = '';
      if (q.id !== 'original' && original) {
        const pct = Math.round((1 - bytes.length / original) * 100);
        delta = pct > 0
          ? `<span class="delta smaller">−${pct}%</span>`
          : `<span class="delta">larger than original</span>`;
      }
      cell.innerHTML = `${formatBytes(bytes.length)}${delta}`;
    } else if (job.errors[q.id]) {
      cell.textContent = 'Unavailable';
    } else {
      cell.innerHTML = '<span class="pending" aria-label="Calculating"></span>';
    }
  }

  const compressedReady = LEVELS.every((l) => job.bytes[l.id] || job.errors[l.id]);
  els.progress.hidden = compressedReady;
  els.progress.querySelector('.bar span').style.width = `${(job.done / job.total) * 100}%`;
  els.progress.querySelector('.ptext').textContent = `Calculating sizes… ${job.done}/${job.total}`;

  const q = selectedQuality();
  els.download.disabled = !job.bytes[q];
  els.download.textContent = job.bytes[q] || job.errors[q] ? 'Download' : 'Preparing…';
}

function downloadSelected() {
  const bytes = exportJob?.bytes[selectedQuality()];
  if (!bytes) return;
  download(bytes, exportName());
  els.dialog.close();
  showToast('PDF exported');
}

function exportName() {
  const used = new Set(pages.map((p) => p.docId));
  if (used.size === 1) {
    const name = docs.get([...used][0]).name.replace(/\.pdf$/i, '');
    return `${name} (edited).pdf`;
  }
  return 'merged.pdf';
}

function download(bytes, filename) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/* ---------- Toast ---------- */

let toastTimer;
function showToast(message, action) {
  clearTimeout(toastTimer);
  els.toast.replaceChildren(document.createTextNode(message));
  if (action) {
    const btn = document.createElement('button');
    btn.textContent = action.label;
    btn.onclick = action.onClick;
    els.toast.appendChild(btn);
  }
  els.toast.hidden = false;
  toastTimer = setTimeout(hideToast, action ? 6000 : 3000);
}

function hideToast() {
  els.toast.hidden = true;
}

/* ---------- Controls ---------- */

function openPicker() {
  els.input.value = '';
  els.input.click();
}

els.dropzone.addEventListener('click', openPicker);
els.add.addEventListener('click', openPicker);
els.input.addEventListener('change', () => addFiles(els.input.files));
els.exportBtn.addEventListener('click', openExportDialog);
els.options.addEventListener('change', updateExportDialog);
els.download.addEventListener('click', downloadSelected);
els.cancel.addEventListener('click', () => els.dialog.close());
els.dialog.addEventListener('click', (e) => {
  if (e.target === els.dialog) els.dialog.close(); // backdrop click
});
// Stop rendering in the background if the dialog is closed before sizes are ready
els.dialog.addEventListener('close', cancelExportJob);
els.clear.addEventListener('click', () => {
  cancelExportJob();
  for (const d of docs.values()) d.pdf.destroy();
  docs.clear();
  pageEls.clear();
  selected.clear();
  pages = [];
  undoSnapshot = null;
  hideToast();
  render();
});

document.addEventListener('keydown', (e) => {
  if (!pages.length || els.dialog.open || e.target.closest('input, textarea')) return;
  const mod = e.ctrlKey || e.metaKey;
  if ((e.key === 'Delete' || e.key === 'Backspace') && selected.size) {
    e.preventDefault();
    const keys = new Set(selected);
    removePages((p) => keys.has(p.key));
  } else if (e.key === 'Escape' && selected.size) {
    selected.clear();
    render();
  } else if (mod && e.key.toLowerCase() === 'a') {
    e.preventDefault();
    pages.forEach((p) => selected.add(p.key));
    render();
  } else if (mod && e.key.toLowerCase() === 'z' && undoSnapshot) {
    e.preventDefault();
    undo();
  }
});

// Window-wide file drop (ignores internal page drags, which carry no files)
let dragDepth = 0;
const isFileDrag = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');

window.addEventListener('dragenter', (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  if (dragDepth++ === 0) els.overlay.hidden = false;
});
window.addEventListener('dragover', (e) => {
  if (isFileDrag(e)) e.preventDefault();
});
window.addEventListener('dragleave', (e) => {
  if (!isFileDrag(e)) return;
  if (--dragDepth <= 0) {
    dragDepth = 0;
    els.overlay.hidden = true;
  }
});
window.addEventListener('drop', (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  dragDepth = 0;
  els.overlay.hidden = true;
  addFiles(e.dataTransfer.files);
});

render();
