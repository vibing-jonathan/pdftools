import './style.css';
import { t, LANGS, getLang, setLang, onLangChange } from './i18n.js';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import Sortable from 'sortablejs';
import { LEVELS, Cancelled, buildOriginal, buildCompressed, formatBytes } from './export.js';
import { PAGE_SIZES, drawItems, clearImages } from './items.js';
import { createEditor } from './editor.js';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const COLORS = ['#4f46e5', '#0891b2', '#16a34a', '#d97706', '#db2777', '#7c3aed', '#dc2626', '#0d9488'];
const BLANK_COLOR = '#a1a1aa';
const THUMB_W = 160;
const THUMB_H = 208;

const $ = (id) => document.getElementById(id);
const els = {
  empty: $('empty'),
  dropzone: $('dropzone'),
  workspace: $('workspace'),
  grid: $('grid'),
  files: $('files'),
  input: $('file-input'),
  add: $('add-btn'),
  addPage: $('addpage-btn'),
  pageMenu: $('page-menu'),
  blankSize: $('blank-size'),
  blankBtn: $('blank-btn'),
  home: $('home-btn'),
  lang: $('lang-select'),
  confirm: $('confirm-dialog'),
  exportBtn: $('export-btn'),
  status: $('status'),
  toast: $('toast'),
  overlay: $('drop-overlay'),
  dialog: $('export-dialog'),
  dialogSub: $('export-sub'),
  options: $('export-options'),
  progress: $('export-progress'),
  exportWarn: $('export-warn'),
  download: $('export-download'),
  cancel: $('export-cancel'),
};

// Loaded source files: id -> { id, name, bytes, pdf (pdf.js doc), color, pageCount }
const docs = new Map();
// Current output order. Each page is either a page of a loaded PDF (docId, index)
// or a blank page (docId: null, width, height). `items` holds added text/images,
// `rev` increases with every edit.
// { key, docId, index, width?, height?, items: [], rev }
let pages = [];
// Page DOM elements, cached so thumbnails are only rendered when needed
const pageEls = new Map();
const selected = new Set();
let anchorKey = null;
let undoSnapshot = null;
let nextDocId = 1;
let nextPageKey = 1;

const newPage = (props) => ({ key: `p${nextPageKey++}`, docId: null, index: 0, items: [], rev: 0, ...props });

/* ---------- Loading ---------- */

async function addFiles(fileList) {
  const files = [...fileList].filter(
    (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
  );
  if (!files.length) {
    showToast(t('toast.onlyPdf'));
    return;
  }

  setBusy(true, t('status.loading'));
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
      for (let i = 0; i < pdf.numPages; i++) pages.push(newPage({ docId: id, index: i }));
    } catch (err) {
      console.error(err);
      failed.push(file.name);
    }
  }
  setBusy(false);
  if (failed.length) showToast(t('toast.couldntOpen', { names: failed.join(', ') }));
  render();
}

// Page size in points, as displayed (rotation applied)
async function ensureSize(p) {
  if (!p.width) {
    const page = await docs.get(p.docId).pdf.getPage(p.index + 1);
    const vp = page.getViewport({ scale: 1 });
    p.width = vp.width;
    p.height = vp.height;
  }
  return p;
}

/* ---------- Blank pages ---------- */

function sizeFor(sizeId, orientation) {
  const s = PAGE_SIZES.find((x) => x.id === sizeId) ?? PAGE_SIZES[0];
  return orientation === 'landscape' ? { width: s.height, height: s.width } : { width: s.width, height: s.height };
}

function insertBlankAfter(after, size) {
  const p = newPage(size);
  const i = after ? pages.indexOf(after) : -1;
  pages = i === -1 ? [...pages, p] : [...pages.slice(0, i + 1), p, ...pages.slice(i + 1)];
  return p;
}

// Adds a blank page after the last selected page (or at the end) and opens it
function addBlankPage(size) {
  const lastSelected = [...pages].reverse().find((p) => selected.has(p.key));
  const p = insertBlankAfter(lastSelected ?? pages[pages.length - 1], size);
  render();
  editor.open(p);
}

function buildPageMenu() {
  const title = document.createElement('div');
  title.className = 'menu-title';
  title.textContent = t('menu.insertBlank');
  const rows = PAGE_SIZES.map((s) => {
    const row = document.createElement('div');
    row.className = 'menu-row';
    row.innerHTML = `<span class="menu-name">${s.name}</span>`;
    for (const orientation of ['portrait', 'landscape']) {
      const btn = document.createElement('button');
      btn.className = 'menu-btn';
      btn.setAttribute('role', 'menuitem');
      const label = t(`orient.${orientation}`);
      btn.title = t('menu.sizeTitle', { size: s.name, orientation: label });
      const [w, h] = orientation === 'portrait' ? [10, 14] : [14, 10];
      btn.innerHTML = `<svg width="16" height="16" viewBox="0 0 16 16"><rect x="${(16 - w) / 2}" y="${(16 - h) / 2}" width="${w}" height="${h}" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>${label}`;
      btn.onclick = () => {
        closePageMenu();
        addBlankPage(sizeFor(s.id, orientation));
      };
      row.appendChild(btn);
    }
    return row;
  });
  els.pageMenu.replaceChildren(title, ...rows);
}

function togglePageMenu() {
  const open = els.pageMenu.hidden;
  els.pageMenu.hidden = !open;
  els.addPage.setAttribute('aria-expanded', String(open));
}

function closePageMenu() {
  els.pageMenu.hidden = true;
  els.addPage.setAttribute('aria-expanded', 'false');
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
  const p = el._page;
  const token = (el._thumbToken = (el._thumbToken || 0) + 1);
  try {
    await ensureSize(p);
    const dpr = window.devicePixelRatio || 1;
    const fit = Math.min(THUMB_W / p.width, THUMB_H / p.height);
    const scale = fit * dpr;

    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(p.width * scale);
    canvas.height = Math.floor(p.height * scale);
    canvas.style.width = `${Math.floor(p.width * fit)}px`;
    const ctx = canvas.getContext('2d');
    if (p.docId != null) {
      const page = await docs.get(p.docId).pdf.getPage(p.index + 1);
      await page.render({ canvasContext: ctx, viewport: page.getViewport({ scale }) }).promise;
    } else {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    if (p.items.length) drawItems(ctx, p.items, scale);
    if (token !== el._thumbToken) return; // a newer render started meanwhile
    el.querySelector('.thumb').replaceChildren(canvas);
  } catch (err) {
    console.error(err);
    el.querySelector('.thumb').textContent = t('page.previewUnavailable');
  }
}

function createPageEl(p) {
  const doc = docs.get(p.docId);
  const el = document.createElement('div');
  el.className = 'page';
  el.dataset.key = p.key;
  el._page = p;
  el.innerHTML = `
    <div class="thumb"><div class="placeholder"></div></div>
    <div class="meta"><span class="dot" style="background:${doc ? doc.color : BLANK_COLOR}"></span><span class="label"></span></div>
    <button class="edit page-btn">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
    </button>
    <button class="remove page-btn">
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

// Text on a cached page element, refreshed on every render so it follows the language
function labelPageEl(el, p) {
  const doc = docs.get(p.docId);
  el.title = doc ? t('page.title', { name: doc.name, n: p.index + 1 }) : t('page.blank');
  const edit = el.querySelector('.edit');
  edit.title = t('page.editTitle');
  edit.setAttribute('aria-label', t('page.edit'));
  const remove = el.querySelector('.remove');
  remove.title = t('page.remove');
  remove.setAttribute('aria-label', t('page.remove'));
}

function render() {
  const hasPages = pages.length > 0;
  els.empty.hidden = hasPages;
  els.workspace.hidden = !hasPages;
  els.add.hidden = els.addPage.hidden = els.exportBtn.hidden = !hasPages;
  els.home.classList.toggle('can-go-home', hasPages);
  els.home.title = hasPages ? t('home.title') : '';
  if (!hasPages) closePageMenu();

  // Drop selection entries for pages that no longer exist
  const live = new Set(pages.map((p) => p.key));
  for (const key of selected) if (!live.has(key)) selected.delete(key);

  els.grid.replaceChildren(
    ...pages.map((p, i) => {
      const el = getPageEl(p);
      el.classList.toggle('selected', selected.has(p.key));
      el.querySelector('.label').textContent = `${i + 1}`;
      labelPageEl(el, p);
      return el;
    }),
  );

  renderFileChips();
  updateStatus();
}

function renderFileChips() {
  const counts = new Map();
  for (const p of pages) if (p.docId != null) counts.set(p.docId, (counts.get(p.docId) || 0) + 1);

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
          <span class="count"></span>
          <button>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>`;
        chip.querySelector('.name').textContent = d.name;
        chip.querySelector('.count').textContent =
          n === d.pageCount ? t('file.count', { n }) : t('file.countPartial', { n, total: d.pageCount });
        const btn = chip.querySelector('button');
        btn.title = t('file.removeTitle');
        btn.setAttribute('aria-label', t('file.remove'));
        btn.onclick = () => {
          removePages((p) => p.docId === d.id, t('toast.removedFile', { name: d.name }));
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
  els.status.textContent = s ? t('status.selected', { n: s }) : t('pages.count', { n: pages.length });
}

function setBusy(busy, label) {
  els.exportBtn.disabled = busy;
  els.add.disabled = busy;
  if (busy) els.status.textContent = label;
  else updateStatus();
}

/* ---------- Editing ---------- */

const editor = createEditor({
  docs,
  getPages: () => pages,
  ensureSize,
  insertBlankAfter,
  toast: showToast,
  onClose(editedKeys) {
    render();
    for (const key of editedKeys) {
      const el = pageEls.get(key);
      if (el) renderThumb(el);
    }
  },
});

function openEditor(key) {
  const p = pages.find((x) => x.key === key);
  if (p) editor.open(p);
}

function removePages(predicate, message) {
  const before = pages;
  const after = pages.filter((p) => !predicate(p));
  const removed = before.length - after.length;
  if (!removed) return;
  undoSnapshot = before;
  pages = after;
  render();
  showToast(message || t('toast.pagesRemoved', { n: removed }), {
    label: t('toast.undo'),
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
  filter: '.page-btn',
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
  if (e.target.closest('.edit')) {
    openEditor(key);
    return;
  }
  if (e.target.closest('.remove')) {
    // Removing a selected page removes the whole selection
    if (selected.has(key) && selected.size > 1) {
      const keys = new Set(selected);
      removePages((p) => keys.has(p.key));
    } else {
      removePages((p) => p.key === key, t('toast.pageRemoved'));
    }
    return;
  }
  toggleSelect(key, { range: e.shiftKey, additive: e.ctrlKey || e.metaKey });
});

els.grid.addEventListener('dblclick', (e) => {
  const pageEl = e.target.closest('.page');
  if (pageEl && !e.target.closest('.page-btn')) openEditor(pageEl.dataset.key);
});

/* ---------- Export ---------- */

const QUALITIES = [{ id: 'original' }, ...LEVELS];

// Builds every quality for the current pages. A finished job stays cached
// until the page order or any page content changes, so reopening the dialog is instant.
let exportJob = null;

const pagesSignature = () => pages.map((p) => `${p.key}@${p.rev}`).join('|');

function startExportJob() {
  const snapshot = pages.map((p) => ({ ...p, items: p.items.map((it) => ({ ...it })) }));
  const job = {
    sig: pagesSignature(),
    bytes: {},
    errors: {},
    lossyText: false,
    done: 0,
    total: snapshot.length,
    finished: false,
    cancelled: false,
  };

  (async () => {
    try {
      const result = await buildOriginal(snapshot, docs);
      job.bytes.original = result.bytes;
      job.lossyText = result.lossyText;
    } catch (err) {
      console.error(err);
      job.errors.original = true;
    }
    updateExportDialog();
    try {
      if (!job.bytes.original) throw new Error('Original build failed');
      Object.assign(
        job.bytes,
        await buildCompressed(job.bytes.original, {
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

  els.dialogSub.textContent = t('export.sub', { pages: t('pages.count', { n: pages.length }) });
  els.options.replaceChildren(
    ...QUALITIES.map((q, i) => {
      const label = document.createElement('label');
      label.className = 'option';
      label.innerHTML = `
        <input type="radio" name="quality" value="${q.id}" ${i === 0 ? 'checked' : ''} />
        <div class="text"><div class="name">${t(`quality.${q.id}`)}</div><div class="desc">${t(`quality.${q.id}.desc`)}</div></div>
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
          : `<span class="delta">${t('export.larger')}</span>`;
      }
      cell.innerHTML = `<bdi>${formatBytes(bytes.length)}</bdi>${delta}`;
    } else if (job.errors[q.id]) {
      cell.textContent = t('export.unavailable');
    } else {
      cell.innerHTML = `<span class="pending" aria-label="${t('export.calculating')}"></span>`;
    }
  }

  els.exportWarn.hidden = !job.lossyText;
  const compressedReady = LEVELS.every((l) => job.bytes[l.id] || job.errors[l.id]);
  els.progress.hidden = compressedReady;
  els.progress.querySelector('.bar span').style.width = `${(job.done / job.total) * 100}%`;
  els.progress.querySelector('.ptext').textContent = t('export.progress', { done: job.done, total: job.total });

  const q = selectedQuality();
  els.download.disabled = !job.bytes[q];
  els.download.textContent = job.bytes[q] || job.errors[q] ? t('export.download') : t('export.preparing');
}

function downloadSelected() {
  const bytes = exportJob?.bytes[selectedQuality()];
  if (!bytes) return;
  download(bytes, exportName());
  els.dialog.close();
  showToast(t('toast.exported'));
}

function exportName() {
  const used = new Set(pages.filter((p) => p.docId != null).map((p) => p.docId));
  if (used.size === 0) return 'document.pdf';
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

els.blankSize.replaceChildren(
  ...PAGE_SIZES.map((s) => {
    const o = document.createElement('option');
    o.value = s.id;
    o.textContent = s.name;
    return o;
  }),
);
// Letter is the norm in the US and Canada, A4 nearly everywhere else
if (/^en-(US|CA)$/i.test(navigator.language)) els.blankSize.value = 'letter';

els.blankBtn.addEventListener('click', () => {
  const orientation = document.querySelector('input[name="blank-orient"]:checked').value;
  addBlankPage(sizeFor(els.blankSize.value, orientation));
});

buildPageMenu();
els.addPage.addEventListener('click', togglePageMenu);
document.addEventListener('pointerdown', (e) => {
  if (!els.pageMenu.hidden && !e.target.closest('.menu-wrap')) closePageMenu();
});

els.dropzone.addEventListener('click', openPicker);
els.add.addEventListener('click', openPicker);
els.input.addEventListener('change', () => addFiles(els.input.files));
els.exportBtn.addEventListener('click', openExportDialog);
els.options.addEventListener('change', updateExportDialog);
els.download.addEventListener('click', downloadSelected);
els.cancel.addEventListener('click', () => els.dialog.close());
for (const d of [els.dialog, els.confirm]) {
  d.addEventListener('click', (e) => {
    if (e.target === d) d.close(); // backdrop click
  });
}
// Stop rendering in the background if the dialog is closed before sizes are ready
els.dialog.addEventListener('close', cancelExportJob);

// Back to the start screen. Asks first unless there is nothing to lose
// (e.g. a single untouched blank page).
function goHome() {
  if (!pages.length) return;
  const hasWork = pages.some((p) => p.docId != null || p.items.length);
  if (hasWork) els.confirm.showModal();
  else startOver();
}

els.home.addEventListener('click', goHome);
$('confirm-cancel').addEventListener('click', () => els.confirm.close());
$('confirm-ok').addEventListener('click', () => {
  els.confirm.close();
  startOver();
});

function startOver() {
  cancelExportJob();
  for (const d of docs.values()) d.pdf.destroy();
  docs.clear();
  pageEls.clear();
  selected.clear();
  pages = [];
  undoSnapshot = null;
  clearImages();
  editor.reset();
  hideToast();
  render();
}

/* ---------- Language ---------- */

els.lang.replaceChildren(
  ...LANGS.map((l) => {
    const o = document.createElement('option');
    o.value = l.id;
    o.textContent = l.label;
    o.lang = l.id;
    return o;
  }),
);
els.lang.value = getLang();
els.lang.addEventListener('change', () => setLang(els.lang.value));

onLangChange(() => {
  els.lang.value = getLang();
  buildPageMenu();
  editor.refreshLanguage();
  render();
  for (const el of els.grid.querySelectorAll('.page')) {
    // Failed previews show a message in the old language
    if (!el.querySelector('canvas, .placeholder')) renderThumb(el);
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !els.pageMenu.hidden) {
    closePageMenu();
    return;
  }
  if (editor.isOpen() || !pages.length || document.querySelector('dialog[open]') || e.target.closest('input, textarea, select')) return;
  const mod = e.ctrlKey || e.metaKey;
  if ((e.key === 'Delete' || e.key === 'Backspace') && selected.size) {
    e.preventDefault();
    const keys = new Set(selected);
    removePages((p) => keys.has(p.key));
  } else if (e.key === 'Enter' && selected.size === 1) {
    e.preventDefault();
    openEditor([...selected][0]);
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

// Window-wide file drop (ignores internal page drags, which carry no files).
// While the editor is open, dropped images go onto the current page.
let dragDepth = 0;
const isFileDrag = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');

window.addEventListener('dragenter', (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  if (dragDepth++ === 0) {
    els.overlay.querySelector('span').textContent = editor.isOpen() ? t('drop.images') : t('drop.pdfs');
    els.overlay.hidden = false;
  }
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
  if (editor.isOpen()) editor.handleDrop(e.dataTransfer.files, e.clientX, e.clientY);
  else addFiles(e.dataTransfer.files);
});

render();
