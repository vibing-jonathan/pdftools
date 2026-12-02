import {
  FONTS,
  LINE_HEIGHT,
  cssFont,
  newItemId,
  cloneItems,
  hasUnsupportedChars,
  imageStore,
  loadImage,
  initialImageBox,
} from './items.js';
import { t } from './i18n.js';

const PX_PER_PT = 96 / 72; // 100% zoom = real size on screen
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 6;
const MAX_CANVAS_SIDE = 5000;
const MIN_IMAGE = 8; // pt
const MIN_TEXT_W = 20; // pt
const ITEM_MIME = 'application/x-pdftools-item';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const isTyping = (t) => !!t?.closest?.('input, textarea, select, [contenteditable]');

/**
 * ctx: {
 *   docs,                          // Map of loaded source PDFs
 *   getPages(),                    // current page order
 *   ensureSize(page),              // resolves page.width / page.height
 *   insertBlankAfter(page, size),  // returns the new page
 *   onClose(editedKeys),
 *   toast(message),
 * }
 */
export function createEditor(ctx) {
  const $ = (id) => document.getElementById(id);
  const root = $('editor');
  const stage = $('ed-stage');
  const pageEl = $('ed-page');
  const layer = $('ed-items');
  const selBox = $('ed-sel');
  const imageInput = $('ed-image-input');
  const P = {
    font: $('p-font'),
    size: $('p-size'),
    bold: $('p-bold'),
    italic: $('p-italic'),
    underline: $('p-underline'),
    color: $('p-color'),
    warn: $('p-warn'),
    align: [...root.querySelectorAll('[data-align]')],
  };

  function buildFontOptions() {
    const value = P.font.value;
    P.font.replaceChildren(
      ...Object.entries(FONTS).map(([id, f]) => {
        const o = document.createElement('option');
        o.value = id;
        o.textContent = t(`font.${id}`);
        o.style.fontFamily = f.css;
        return o;
      }),
    );
    if (value) P.font.value = value;
  }
  buildFontOptions();

  let page = null;
  let zoom = 1;
  let fitMode = true;
  let selectedId = null;
  let editingId = null;
  let editState = null;
  const history = new Map(); // page key -> { undo: [], redo: [] }
  let lastPush = { key: null, page: null, t: 0 };
  const edited = new Set();
  let textDefaults = { font: 'sans', size: 16, bold: false, italic: false, underline: false, color: '#18181b', align: 'left' };

  const isOpen = () => !root.hidden;
  const findItem = (id) => page?.items.find((i) => i.id === id);
  const selected = () => (selectedId ? findItem(selectedId) : null);
  const itemEl = (id) => layer.querySelector(`[data-id="${id}"]`);

  /* ---------- Open / close / navigation ---------- */

  async function open(p) {
    root.hidden = false;
    document.body.classList.add('editor-open');
    await showPage(p);
  }

  async function showPage(p) {
    if (placing) {
      placing = false;
      root.classList.remove('placing-text');
      $('ed-add-text').setAttribute('aria-pressed', 'false');
    }
    stopEditing();
    selectedId = null;
    page = p;
    pageEl.querySelector('canvas')?.remove();
    layer.replaceChildren();
    await ctx.ensureSize(p);
    if (page !== p) return;
    setZoom(fitZoom(), true);
    stage.scrollTo(0, 0);
    updateProps();
  }

  function close() {
    if (!isOpen()) return;
    stopEditing();
    root.hidden = true;
    document.body.classList.remove('editor-open');
    baseTask?.cancel();
    const keys = [...edited];
    edited.clear();
    page = null;
    ctx.onClose(keys);
  }

  function go(delta) {
    const pages = ctx.getPages();
    const i = pages.indexOf(page) + delta;
    if (i >= 0 && i < pages.length) showPage(pages[i]);
  }

  function addPage() {
    stopEditing();
    const np = ctx.insertBlankAfter(page, { width: page.width, height: page.height });
    edited.add(np.key);
    showPage(np);
  }

  /* ---------- Zoom and base page rendering ---------- */

  function fitZoom() {
    const r = stage.getBoundingClientRect();
    return Math.min((r.width - 64) / page.width, (r.height - 64) / page.height);
  }

  function setZoom(z, fit = false) {
    fitMode = fit;
    zoom = clamp(z, MIN_ZOOM, MAX_ZOOM);
    pageEl.style.width = `${page.width * zoom}px`;
    pageEl.style.height = `${page.height * zoom}px`;
    $('ed-zoom-label').textContent = `${Math.round((zoom / PX_PER_PT) * 100)}%`;
    renderItems();
    scheduleBase();
  }

  let baseToken = 0;
  let baseTask = null;
  let baseTimer = null;

  function scheduleBase() {
    clearTimeout(baseTimer);
    // Render right away when there is no canvas yet, otherwise wait for zooming to settle
    baseTimer = setTimeout(renderBase, pageEl.querySelector('canvas') ? 150 : 0);
  }

  async function renderBase() {
    const token = ++baseToken;
    const p = page;
    baseTask?.cancel();
    baseTask = null;
    if (!p || p.docId == null) return; // blank page: plain white background
    const pdfPage = await ctx.docs.get(p.docId).pdf.getPage(p.index + 1);
    if (token !== baseToken) return;
    const dpr = window.devicePixelRatio || 1;
    const scale = Math.min(zoom * dpr, MAX_CANVAS_SIDE / Math.max(p.width, p.height));
    const viewport = pdfPage.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.className = 'ed-canvas';
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const task = pdfPage.render({ canvasContext: canvas.getContext('2d'), viewport });
    baseTask = task;
    try {
      await task.promise;
    } catch (err) {
      if (err?.name !== 'RenderingCancelledException') console.error(err);
      return;
    }
    if (token !== baseToken) return;
    const old = pageEl.querySelector('canvas');
    if (old) old.replaceWith(canvas);
    else pageEl.prepend(canvas);
  }

  /* ---------- Item rendering ---------- */

  function applyTextStyle(node, it) {
    node.style.font = cssFont(it, it.size * zoom); // resets line-height, so set it after
    node.style.lineHeight = `${it.size * LINE_HEIGHT * zoom}px`;
    node.style.color = it.color;
    node.style.textAlign = it.align;
    node.style.textDecoration = it.underline ? 'underline' : 'none';
  }

  function createItemEl(it) {
    const el = document.createElement('div');
    el.className = `item item-${it.type}`;
    el.dataset.id = it.id;
    if (it.type === 'image') {
      const img = document.createElement('img');
      img.alt = '';
      img.draggable = false;
      el.append(img);
    } else {
      const txt = document.createElement('div');
      txt.className = 'txt';
      el.append(txt);
    }
    return el;
  }

  function updateItemEl(el, it) {
    el.style.left = `${it.x * zoom}px`;
    el.style.top = `${it.y * zoom}px`;
    el.style.width = `${it.w * zoom}px`;
    el.classList.toggle('selected', it.id === selectedId);
    if (it.type === 'image') {
      el.style.height = `${it.h * zoom}px`;
      const img = el.firstChild;
      const url = imageStore.get(it.imageId)?.url ?? '';
      if (img.dataset.url !== url) {
        img.src = url;
        img.dataset.url = url;
      }
    } else {
      const txt = el.querySelector('.txt');
      applyTextStyle(txt, it);
      // A trailing newline only takes up a line in the box if something follows it
      txt.textContent = !it.text || it.text.endsWith('\n') ? `${it.text}​` : it.text;
      const ta = el.querySelector('textarea');
      if (ta) {
        applyTextStyle(ta, it);
        autosize(ta);
      }
    }
  }

  function renderItems() {
    if (!page) return;
    const existing = new Map([...layer.children].map((el) => [el.dataset.id, el]));
    const wanted = page.items.map((it) => {
      const el = existing.get(it.id) || createItemEl(it);
      updateItemEl(el, it);
      return el;
    });
    const same = wanted.length === layer.children.length && wanted.every((el, i) => layer.children[i] === el);
    if (!same) {
      const focused = document.activeElement;
      layer.replaceChildren(...wanted);
      if (focused?.tagName === 'TEXTAREA' && layer.contains(focused)) focused.focus();
    }
    for (const it of page.items) {
      if (it.type === 'text') it.h = itemEl(it.id).offsetHeight / zoom;
    }
    updateSelection();
  }

  function updateSelection() {
    const it = selected();
    selBox.hidden = !it;
    if (!it) return;
    selBox.className = `sel-box sel-${it.type}${editingId ? ' editing' : ''}`;
    selBox.style.left = `${it.x * zoom}px`;
    selBox.style.top = `${it.y * zoom}px`;
    selBox.style.width = `${it.w * zoom}px`;
    selBox.style.height = `${it.h * zoom}px`;
  }

  function autosize(ta) {
    ta.style.height = '0px';
    ta.style.height = `${ta.scrollHeight}px`;
  }

  function select(id) {
    selectedId = id;
    renderItems();
    updateProps();
  }

  /* ---------- History ---------- */

  function hist() {
    let h = history.get(page.key);
    if (!h) history.set(page.key, (h = { undo: [], redo: [] }));
    return h;
  }

  // Snapshot before a change. Changes with the same coalesce key in quick
  // succession (typing a size, dragging a color picker, nudging) share one entry.
  function pushHistory(coalesceKey) {
    const now = performance.now();
    if (coalesceKey && lastPush.key === coalesceKey && lastPush.page === page.key && now - lastPush.t < 1000) {
      lastPush.t = now;
      return;
    }
    lastPush = { key: coalesceKey, page: page.key, t: now };
    const h = hist();
    h.undo.push(cloneItems(page.items));
    if (h.undo.length > 100) h.undo.shift();
    h.redo = [];
  }

  function markEdited() {
    page.rev++;
    edited.add(page.key);
  }

  function restore(from, to) {
    stopEditing();
    const h = hist();
    if (!h[from].length) return;
    h[to].push(cloneItems(page.items));
    page.items = h[from].pop();
    lastPush = { key: null, page: null, t: 0 };
    if (!findItem(selectedId)) selectedId = null;
    markEdited();
    renderItems();
    updateProps();
  }
  const undo = () => restore('undo', 'redo');
  const redo = () => restore('redo', 'undo');

  // Apply a change to the selected item as one undoable step
  function change(fn, coalesceKey) {
    const it = selected();
    if (!it) return;
    pushHistory(coalesceKey);
    fn(it);
    if (it.type === 'text') {
      const { font, size, bold, italic, underline, color, align } = it;
      textDefaults = { font, size, bold, italic, underline, color, align };
    }
    markEdited();
    renderItems();
    updateProps();
  }

  /* ---------- Adding content ---------- */

  // Center of the part of the page that is currently visible, in page points
  function viewCenter() {
    const s = stage.getBoundingClientRect();
    const p = pageEl.getBoundingClientRect();
    const cx = (Math.max(s.left, p.left) + Math.min(s.right, p.right)) / 2;
    const cy = (Math.max(s.top, p.top) + Math.min(s.bottom, p.bottom)) / 2;
    return { x: (cx - p.left) / zoom, y: (cy - p.top) / zoom };
  }

  function clampPos(it) {
    const minVis = (len) => Math.min(24, len / 2);
    const h = it.h || it.size * LINE_HEIGHT;
    it.x = clamp(it.x, -it.w + minVis(it.w), page.width - minVis(it.w));
    it.y = clamp(it.y, -h + minVis(h), page.height - minVis(h));
  }

  // `box` ({ x, y, w } in points) comes from placing the box with the mouse;
  // without it (e.g. pasted text) the box goes in the middle of the visible area
  function addText(text = '', box = null) {
    cancelPlacing();
    stopEditing();
    pushHistory();
    const lh = textDefaults.size * LINE_HEIGHT;
    let x, y, w;
    if (box) {
      ({ x, y, w } = box);
    } else {
      const c = viewCenter();
      w = Math.min(280, page.width - 72);
      x = c.x - w / 2;
      y = c.y - lh / 2;
    }
    const it = { id: newItemId(), type: 'text', text, ...textDefaults, x, y, w, h: lh };
    clampPos(it);
    page.items.push(it);
    if (text) {
      markEdited();
      select(it.id);
    } else {
      select(it.id);
      startEditing(it.id, { fresh: true });
    }
  }

  /* ---------- Placing a new text box ---------- */

  // After clicking "Text", the next click on the page sets where the box goes;
  // dragging sideways also sets its width
  let placing = false;
  const ghost = document.createElement('div');
  ghost.className = 'place-ghost';
  ghost.hidden = true;
  pageEl.append(ghost);

  function setPlacing(on) {
    placing = on;
    root.classList.toggle('placing-text', on);
    $('ed-add-text').setAttribute('aria-pressed', String(on));
    if (on) stopEditing();
    select(null); // also refreshes the hint in the properties bar
  }

  function cancelPlacing() {
    if (placing) setPlacing(false);
  }

  function beginPlace(e) {
    e.preventDefault();
    const r = pageEl.getBoundingClientRect();
    const toPage = (ev) => ({
      x: clamp((ev.clientX - r.left) / zoom, 0, page.width),
      y: clamp((ev.clientY - r.top) / zoom, 0, page.height),
    });
    const start = toPage(e);
    const lh = textDefaults.size * LINE_HEIGHT;
    let dragged = false;

    const onMove = (ev) => {
      if (!dragged && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return;
      dragged = true;
      const p = toPage(ev);
      ghost.hidden = false;
      ghost.style.left = `${Math.min(start.x, p.x) * zoom}px`;
      ghost.style.top = `${start.y * zoom}px`;
      ghost.style.width = `${Math.abs(p.x - start.x) * zoom}px`;
      ghost.style.height = `${lh * zoom}px`;
    };
    const finish = (ev, cancelled) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      ghost.hidden = true;
      if (cancelled) return;
      const p = toPage(ev);
      const dragW = Math.abs(p.x - start.x);
      if (dragged && dragW >= 40) {
        // Dragged: the box spans exactly what was dragged, top at the start point
        addText('', { x: Math.min(start.x, p.x), y: start.y, w: dragW });
      } else {
        // Clicked: the box starts at the cursor, with its first line centered on it
        const w = clamp(page.width - start.x - 12, 80, 280);
        const x = start.x + w > page.width ? Math.max(0, page.width - w) : start.x;
        addText('', { x, y: start.y - lh / 2, w });
      }
    };
    const onUp = (ev) => finish(ev, false);
    const onCancel = (ev) => finish(ev, true);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }

  async function addImages(files, at) {
    const list = [...files].filter(
      (f) => f.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(f.name),
    );
    if (!list.length) return false;
    cancelPlacing();
    stopEditing();
    const loaded = [];
    for (const f of list) {
      try {
        loaded.push(await loadImage(f));
      } catch (err) {
        console.error(err);
        ctx.toast(t('ed.couldntRead', { name: f.name }));
      }
    }
    if (!loaded.length || !page) return true;
    pushHistory();
    loaded.forEach((entry, n) => {
      const box = initialImageBox(entry, page.width, page.height);
      const it = { id: newItemId(), type: 'image', imageId: entry.id, ...box };
      if (at) {
        it.x = at.x - it.w / 2;
        it.y = at.y - it.h / 2;
      }
      it.x += n * 16;
      it.y += n * 16;
      clampPos(it);
      page.items.push(it);
      selectedId = it.id;
    });
    markEdited();
    renderItems();
    updateProps();
    return true;
  }

  function pasteItem(data) {
    if (data.type === 'image' && !imageStore.has(data.imageId)) return;
    stopEditing();
    pushHistory();
    const it = { ...data, id: newItemId(), x: data.x + 12, y: data.y + 12 };
    clampPos(it);
    page.items.push(it);
    markEdited();
    select(it.id);
  }

  function duplicate() {
    const it = selected();
    if (it) pasteItem(it);
  }

  function remove() {
    const it = selected();
    if (!it) return;
    stopEditing();
    pushHistory();
    page.items = page.items.filter((i) => i !== it);
    selectedId = null;
    markEdited();
    renderItems();
    updateProps();
  }

  function moveLayer(delta) {
    const it = selected();
    if (!it) return;
    const i = page.items.indexOf(it);
    const j = i + delta;
    if (j < 0 || j >= page.items.length) return;
    change(() => {
      const items = page.items.slice();
      [items[i], items[j]] = [items[j], items[i]];
      page.items = items;
    });
  }

  // Image sizing; `cover` false = fit inside the page, true = cover the page
  function fitImage(cover) {
    change((it) => {
      const e = imageStore.get(it.imageId);
      const s = (cover ? Math.max : Math.min)(page.width / e.width, page.height / e.height);
      it.w = e.width * s;
      it.h = e.height * s;
      it.x = (page.width - it.w) / 2;
      it.y = (page.height - it.h) / 2;
    });
  }

  function originalSize() {
    change((it) => {
      const e = imageStore.get(it.imageId);
      const cx = it.x + it.w / 2;
      const cy = it.y + it.h / 2;
      it.w = (e.width * 72) / 96;
      it.h = (e.height * 72) / 96;
      it.x = cx - it.w / 2;
      it.y = cy - it.h / 2;
      clampPos(it);
    });
  }

  /* ---------- Text editing ---------- */

  function startEditing(id, { fresh = false } = {}) {
    const it = findItem(id);
    if (!it || it.type !== 'text') return;
    if (editingId) stopEditing();
    if (!fresh) pushHistory();
    editingId = id;
    editState = { fresh, before: it.text, depth: hist().undo.length };
    select(id);

    const el = itemEl(id);
    const ta = document.createElement('textarea');
    ta.className = 'txt-edit';
    ta.value = it.text;
    ta.rows = 1;
    ta.placeholder = t('ed.typeHere');
    el.classList.add('editing');
    el.append(ta);
    applyTextStyle(ta, it);
    autosize(ta);

    ta.addEventListener('input', () => {
      it.text = ta.value;
      autosize(ta);
      it.h = el.offsetHeight / zoom;
      updateSelection();
      updateWarn(it);
    });
    ta.addEventListener('blur', stopEditing);
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation(); // keep editor shortcuts out of the text box
      if (e.key === 'Escape') {
        e.preventDefault();
        ta.blur();
      }
    });
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
    updateSelection();
  }

  function stopEditing() {
    if (!editingId) return;
    const id = editingId;
    editingId = null; // set first: removing the textarea fires blur again
    const it = findItem(id);
    const el = itemEl(id);
    el?.classList.remove('editing');
    el?.querySelector('textarea')?.remove();
    const { fresh, before, depth } = editState;
    const untouched = hist().undo.length === depth;
    if (it) {
      if (!it.text.trim()) {
        page.items = page.items.filter((i) => i !== it);
        if (selectedId === id) selectedId = null;
        if (fresh && untouched) hist().undo.pop(); // created then abandoned: no history entry
        else markEdited();
      } else if (fresh || it.text !== before) {
        markEdited();
      } else if (untouched) {
        hist().undo.pop(); // opened and closed without changes
      }
    }
    renderItems();
    updateProps();
  }

  /* ---------- Properties bar ---------- */

  function setPressed(btn, on) {
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  function updateWarn(it) {
    P.warn.hidden = !hasUnsupportedChars(it.text);
  }

  function updateProps() {
    if (!page) return;
    const it = selected();
    $('props-empty').textContent = placing ? t('ed.placeHint') : t('ed.emptyHint');
    $('props-empty').hidden = !!it;
    $('props-text').hidden = it?.type !== 'text';
    $('props-image').hidden = it?.type !== 'image';
    $('props-common').hidden = !it;
    if (it?.type === 'text') {
      P.font.value = it.font;
      if (document.activeElement !== P.size) P.size.value = it.size;
      setPressed(P.bold, it.bold);
      setPressed(P.italic, it.italic);
      setPressed(P.underline, it.underline);
      P.color.value = it.color;
      for (const b of P.align) setPressed(b, b.dataset.align === it.align);
      updateWarn(it);
    }
    if (it) {
      const i = page.items.indexOf(it);
      $('p-forward').disabled = i === page.items.length - 1;
      $('p-backward').disabled = i === 0;
    }
    const pages = ctx.getPages();
    const idx = pages.indexOf(page);
    $('ed-pageno').textContent = t('ed.pageNo', { n: idx + 1, total: pages.length });
    $('ed-prev').disabled = idx <= 0;
    $('ed-next').disabled = idx >= pages.length - 1;
    const h = history.get(page.key);
    $('ed-undo').disabled = !h?.undo.length;
    $('ed-redo').disabled = !h?.redo.length;
  }

  P.font.addEventListener('change', () => change((it) => (it.font = P.font.value)));
  P.size.addEventListener('input', () => {
    const v = parseFloat(P.size.value);
    if (v >= 4 && v <= 400) change((it) => (it.size = v), 'size');
  });
  P.size.addEventListener('blur', updateProps);
  P.size.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') P.size.blur();
  });
  P.bold.addEventListener('click', () => change((it) => (it.bold = !it.bold)));
  P.italic.addEventListener('click', () => change((it) => (it.italic = !it.italic)));
  P.underline.addEventListener('click', () => change((it) => (it.underline = !it.underline)));
  P.color.addEventListener('input', () => change((it) => (it.color = P.color.value), 'color'));
  for (const b of P.align) b.addEventListener('click', () => change((it) => (it.align = b.dataset.align)));

  $('p-fit').addEventListener('click', () => fitImage(false));
  $('p-fill').addEventListener('click', () => fitImage(true));
  $('p-orig').addEventListener('click', originalSize);
  $('p-center-h').addEventListener('click', () => change((it) => (it.x = (page.width - it.w) / 2)));
  $('p-center-v').addEventListener('click', () => change((it) => (it.y = (page.height - it.h) / 2)));
  $('p-forward').addEventListener('click', () => moveLayer(1));
  $('p-backward').addEventListener('click', () => moveLayer(-1));
  $('p-duplicate').addEventListener('click', duplicate);
  $('p-delete').addEventListener('click', remove);

  // Clicking toolbar buttons shouldn't steal focus from a text box being edited,
  // so styling can be changed while typing
  for (const b of root.querySelectorAll('.ed-props button')) {
    b.addEventListener('mousedown', (e) => e.preventDefault());
  }

  $('ed-prev').addEventListener('click', () => go(-1));
  $('ed-next').addEventListener('click', () => go(1));
  $('ed-addpage').addEventListener('click', addPage);
  $('ed-add-text').addEventListener('click', () => setPlacing(!placing));
  $('ed-add-image').addEventListener('click', () => {
    imageInput.value = '';
    imageInput.click();
  });
  imageInput.addEventListener('change', () => addImages(imageInput.files));
  $('ed-undo').addEventListener('click', undo);
  $('ed-redo').addEventListener('click', redo);
  $('ed-zoom-in').addEventListener('click', () => setZoom(zoom * 1.25));
  $('ed-zoom-out').addEventListener('click', () => setZoom(zoom / 1.25));
  $('ed-zoom-label').addEventListener('click', () => setZoom(fitZoom(), true));
  $('ed-close').addEventListener('click', close);

  /* ---------- Mouse / touch ---------- */

  function beginDrag(e, it, mode) {
    if (!it) return;
    e.preventDefault();
    const sx = e.clientX;
    const sy = e.clientY;
    const start = { ...it };
    let pushed = false;

    const onMove = (ev) => {
      if (!pushed) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
        pushHistory();
        pushed = true;
      }
      const dx = (ev.clientX - sx) / zoom;
      const dy = (ev.clientY - sy) / zoom;
      if (mode === 'move') {
        it.x = start.x + dx;
        it.y = start.y + dy;
        clampPos(it);
      } else {
        resize(it, start, mode, dx, dy, ev.shiftKey);
      }
      renderItems();
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (pushed) {
        markEdited();
        updateProps();
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  function resize(it, s, dir, dx, dy, free) {
    if (it.type === 'text') {
      if (dir.includes('e')) it.w = Math.max(MIN_TEXT_W, s.w + dx);
      if (dir.includes('w')) {
        it.w = Math.max(MIN_TEXT_W, s.w - dx);
        it.x = s.x + s.w - it.w;
      }
      return;
    }
    let w = s.w;
    let h = s.h;
    if (dir.includes('e')) w = s.w + dx;
    if (dir.includes('w')) w = s.w - dx;
    if (dir.includes('s')) h = s.h + dy;
    if (dir.includes('n')) h = s.h - dy;
    if (dir.length === 2 && !free) {
      // Corners keep the aspect ratio unless Shift is held
      const k = Math.max(w / s.w, h / s.h, MIN_IMAGE / s.w, MIN_IMAGE / s.h);
      w = s.w * k;
      h = s.h * k;
    } else {
      w = Math.max(MIN_IMAGE, w);
      h = Math.max(MIN_IMAGE, h);
    }
    it.w = w;
    it.h = h;
    it.x = dir.includes('w') ? s.x + s.w - w : s.x;
    it.y = dir.includes('n') ? s.y + s.h - h : s.y;
  }

  layer.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (placing) {
      beginPlace(e);
      return;
    }
    const el = e.target.closest('.item');
    if (e.target.tagName === 'TEXTAREA') return; // let the browser handle text editing
    if (editingId) stopEditing();
    if (!el) {
      select(null);
      return;
    }
    select(el.dataset.id);
    beginDrag(e, findItem(el.dataset.id), 'move');
  });

  layer.addEventListener('dblclick', (e) => {
    const el = e.target.closest('.item-text');
    if (el && el.dataset.id !== editingId) startEditing(el.dataset.id);
  });

  selBox.addEventListener('pointerdown', (e) => {
    const handle = e.target.closest('.h');
    if (!handle || e.button !== 0) return;
    e.stopPropagation();
    if (editingId) stopEditing();
    beginDrag(e, selected(), handle.dataset.h);
  });

  stage.addEventListener('pointerdown', (e) => {
    if (e.target !== stage) return; // clicks on the grey area around the page
    if (placing) {
      setPlacing(false);
      return;
    }
    stopEditing();
    select(null);
  });

  stage.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
    },
    { passive: false },
  );

  window.addEventListener('resize', () => {
    if (isOpen() && fitMode) setZoom(fitZoom(), true);
  });

  /* ---------- Keyboard and clipboard ---------- */

  document.addEventListener('keydown', (e) => {
    if (!isOpen() || isTyping(e.target) || document.querySelector('dialog[open]')) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    const it = selected();
    const step = e.shiftKey ? 10 : 1;
    const nudges = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] };

    if (mod && key === 'z') e.shiftKey ? redo() : undo();
    else if (mod && key === 'y') redo();
    else if (mod && key === 'd' && it) duplicate();
    else if (mod && (key === '=' || key === '+')) setZoom(zoom * 1.25);
    else if (mod && key === '-') setZoom(zoom / 1.25);
    else if (mod && key === '0') setZoom(fitZoom(), true);
    else if ((key === 'delete' || key === 'backspace') && it) remove();
    else if (nudges[key] && it) {
      const [dx, dy] = nudges[key];
      change((i) => {
        i.x += dx;
        i.y += dy;
        clampPos(i);
      }, 'nudge');
    } else if (key === 'enter' && it?.type === 'text') startEditing(it.id);
    else if (key === 't' && !mod && !e.altKey) setPlacing(!placing);
    else if (key === 'escape') placing ? setPlacing(false) : it ? select(null) : close();
    else if (key === 'pageup') go(-1);
    else if (key === 'pagedown') go(1);
    else return;
    e.preventDefault();
  });

  document.addEventListener('copy', (e) => {
    const it = selected();
    if (!isOpen() || isTyping(e.target) || !it) return;
    e.preventDefault();
    e.clipboardData.setData(ITEM_MIME, JSON.stringify(it));
    e.clipboardData.setData('text/plain', it.type === 'text' ? it.text : '');
  });

  document.addEventListener('cut', (e) => {
    const it = selected();
    if (!isOpen() || isTyping(e.target) || !it) return;
    e.preventDefault();
    e.clipboardData.setData(ITEM_MIME, JSON.stringify(it));
    e.clipboardData.setData('text/plain', it.type === 'text' ? it.text : '');
    remove();
  });

  document.addEventListener('paste', (e) => {
    if (!isOpen() || isTyping(e.target)) return;
    const dt = e.clipboardData;
    const json = dt.getData(ITEM_MIME);
    const files = [...dt.files].filter((f) => f.type.startsWith('image/'));
    const text = dt.getData('text/plain');
    if (json) {
      try {
        pasteItem(JSON.parse(json));
      } catch {
        return;
      }
    } else if (files.length) addImages(files);
    else if (text.trim()) addText(text);
    else return;
    e.preventDefault();
  });

  /* ---------- Public API ---------- */

  // Files dropped while the editor is open
  function handleDrop(files, clientX, clientY) {
    const r = pageEl.getBoundingClientRect();
    const inside = clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
    const at = inside ? { x: (clientX - r.left) / zoom, y: (clientY - r.top) / zoom } : null;
    addImages(files, at).then((ok) => {
      if (!ok) ctx.toast(t('ed.onlyImages'));
    });
  }

  function reset() {
    history.clear();
  }

  // Static labels are handled by translateDom; this refreshes the generated ones
  function refreshLanguage() {
    buildFontOptions();
    const ta = layer.querySelector('textarea');
    if (ta) ta.placeholder = t('ed.typeHere');
    updateProps();
  }

  return { open, close, isOpen, handleDrop, reset, refreshLanguage };
}
