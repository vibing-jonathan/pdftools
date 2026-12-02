// Minimal localization: a string table per language, `t()` for lookups and
// `translateDom()` for static markup tagged with data-i18n* attributes.

export const LANGS = [
  { id: 'en', label: 'English', dir: 'ltr' },
  { id: 'he', label: 'עברית', dir: 'rtl' },
];

const STORAGE_KEY = 'pdftools.lang';

const en = {
  'app.name': 'PDF Tools',
  'lang.label': 'Language',
  'home.title': 'Back to start',

  'top.addPdfs': 'Add PDFs',
  'top.addPage': 'Add page',
  'top.export': 'Export PDF',

  'empty.dropTitle': 'Drop PDFs here',
  'empty.or': 'or',
  'empty.browse': 'browse files',
  'empty.dropHint': 'Merge, reorder, remove and edit pages. Everything stays on your device.',
  'empty.blankTitle': 'Start from a blank page',
  'empty.blankHint': 'Add text and images, then add more pages as you go.',
  'empty.pageSize': 'Page size',
  'empty.orientation': 'Orientation',
  'empty.createBlank': 'Create blank PDF',
  'orient.portrait': 'Portrait',
  'orient.landscape': 'Landscape',

  'workspace.hint':
    'Drag pages to reorder · Click to select, Shift-click for a range · <kbd>Del</kbd> removes selected · Double-click a page to edit it',

  'menu.insertBlank': 'Insert blank page',
  'menu.sizeTitle': '{size} {orientation}',

  'page.title': '{name} — page {n}',
  'page.blank': 'Blank page',
  'page.edit': 'Edit page',
  'page.editTitle': 'Edit page (or double-click)',
  'page.remove': 'Remove page',
  'page.previewUnavailable': 'Preview unavailable',

  'file.count': '{n} p',
  'file.countPartial': '{n}/{total} p',
  'file.remove': 'Remove file',
  'file.removeTitle': 'Remove all pages from this file',

  'pages.count': ({ n }) => (n === 1 ? '1 page' : `${n} pages`),
  'status.selected': '{n} selected',
  'status.loading': 'Loading…',

  'toast.onlyPdf': 'Only PDF files can be added here — open a page in the editor to add images',
  'toast.couldntOpen': "Couldn't open {names}",
  'toast.removedFile': 'Removed {name}',
  'toast.pageRemoved': 'Page removed',
  'toast.pagesRemoved': ({ n }) => (n === 1 ? 'Removed 1 page' : `Removed ${n} pages`),
  'toast.undo': 'Undo',
  'toast.exported': 'PDF exported',

  'drop.pdfs': 'Drop to add PDFs',
  'drop.images': 'Drop to add images to this page',

  'confirm.title': 'Start over?',
  'confirm.body': "This removes all pages and edits. Files on your device aren't affected.",
  'confirm.cancel': 'Cancel',
  'confirm.ok': 'Start over',

  'export.title': 'Export PDF',
  'export.quality': 'Quality',
  'export.sub': '{pages} · choose a quality',
  'export.warn': "Some characters in your text boxes aren't covered by the built-in PDF fonts and were replaced with “?”.",
  'export.hint': "Compressed options turn pages into images, so text can't be selected or searched.",
  'export.cancel': 'Cancel',
  'export.download': 'Download',
  'export.preparing': 'Preparing…',
  'export.unavailable': 'Unavailable',
  'export.calculating': 'Calculating',
  'export.progress': 'Calculating sizes… {done}/{total}',
  'export.larger': 'larger than original',

  'quality.original': 'Original',
  'quality.original.desc': 'Lossless — keeps selectable text and links',
  'quality.high': 'High',
  'quality.high.desc': 'Sharp, good for printing',
  'quality.medium': 'Medium',
  'quality.medium.desc': 'Good for screens and email',
  'quality.low': 'Low',
  'quality.low.desc': 'Smallest file, readable on screen',

  'font.sans': 'Sans',
  'font.serif': 'Serif',
  'font.mono': 'Mono',

  'ed.label': 'Page editor',
  'ed.prev': 'Previous page',
  'ed.prevTitle': 'Previous page (PgUp)',
  'ed.next': 'Next page',
  'ed.nextTitle': 'Next page (PgDn)',
  'ed.pageNo': 'Page {n} of {total}',
  'ed.addPage': 'Page',
  'ed.addPageTitle': 'Insert a blank page after this one, same size',
  'ed.text': 'Text',
  'ed.textTitle': 'Add a text box, then click on the page to place it (T)',
  'ed.image': 'Image',
  'ed.imageTitle': 'Add an image (you can also drop or paste one)',
  'ed.undo': 'Undo',
  'ed.undoTitle': 'Undo (Ctrl+Z)',
  'ed.redo': 'Redo',
  'ed.redoTitle': 'Redo (Ctrl+Shift+Z)',
  'ed.zoomOut': 'Zoom out',
  'ed.zoomOutTitle': 'Zoom out (Ctrl+−)',
  'ed.zoomIn': 'Zoom in',
  'ed.zoomInTitle': 'Zoom in (Ctrl++)',
  'ed.fitTitle': 'Fit page (Ctrl+0)',
  'ed.done': 'Done',
  'ed.emptyHint': 'Add a text box or image. Drop or paste images straight onto the page. Double-click text to edit it.',
  'ed.placeHint': 'Click on the page where the text box should go, or drag across to set its width too. Esc cancels.',
  'ed.typeHere': 'Type here',
  'ed.couldntRead': "Couldn't read {name}",
  'ed.onlyImages': 'Only images can be added to a page',

  'p.font': 'Font',
  'p.size': 'Font size',
  'p.sizeTitle': 'Font size (pt)',
  'p.bold': 'Bold',
  'p.italic': 'Italic',
  'p.underline': 'Underline',
  'p.color': 'Text color',
  'p.alignLeft': 'Align left',
  'p.alignCenter': 'Align center',
  'p.alignRight': 'Align right',
  'p.warn': 'Some characters can\'t be exported and will appear as “?”',
  'p.warnTitle': 'The built-in PDF fonts only cover Latin characters',
  'p.fit': 'Fit page',
  'p.fitTitle': 'Scale to fit inside the page',
  'p.fill': 'Fill page',
  'p.fillTitle': 'Scale to cover the whole page (edges may be cut off)',
  'p.orig': 'Original size',
  'p.origTitle': "Reset to the image's own size and proportions",
  'p.stretchHint': 'Shift-drag a corner to stretch',
  'p.centerH': 'Center horizontally',
  'p.centerHTitle': 'Center horizontally on page',
  'p.centerV': 'Center vertically',
  'p.centerVTitle': 'Center vertically on page',
  'p.forward': 'Bring forward',
  'p.backward': 'Send backward',
  'p.duplicate': 'Duplicate',
  'p.duplicateTitle': 'Duplicate (Ctrl+D)',
  'p.delete': 'Delete',
  'p.deleteTitle': 'Delete (Del)',
};

const he = {
  'app.name': 'כלי PDF',
  'lang.label': 'שפה',
  'home.title': 'חזרה להתחלה',

  'top.addPdfs': 'הוספת קובצי PDF',
  'top.addPage': 'הוספת עמוד',
  'top.export': 'ייצוא PDF',

  'empty.dropTitle': 'גררו קובצי PDF לכאן',
  'empty.or': 'או',
  'empty.browse': 'בחרו קבצים',
  'empty.dropHint': 'מיזוג, סידור מחדש, מחיקה ועריכה של עמודים. הכול נשאר במכשיר שלכם.',
  'empty.blankTitle': 'התחלה מעמוד ריק',
  'empty.blankHint': 'הוסיפו טקסט ותמונות, ועמודים נוספים לפי הצורך.',
  'empty.pageSize': 'גודל עמוד',
  'empty.orientation': 'כיוון',
  'empty.createBlank': 'יצירת PDF ריק',
  'orient.portrait': 'לאורך',
  'orient.landscape': 'לרוחב',

  'workspace.hint':
    'גררו עמודים כדי לשנות את הסדר · לחיצה לבחירה, Shift+לחיצה לבחירת טווח · <kbd>Del</kbd> מוחק את הנבחרים · לחיצה כפולה על עמוד לעריכה',

  'menu.insertBlank': 'הוספת עמוד ריק',
  'menu.sizeTitle': '{size} {orientation}',

  'page.title': '{name} — עמוד {n}',
  'page.blank': 'עמוד ריק',
  'page.edit': 'עריכת עמוד',
  'page.editTitle': 'עריכת עמוד (או לחיצה כפולה)',
  'page.remove': 'הסרת עמוד',
  'page.previewUnavailable': 'התצוגה המקדימה אינה זמינה',

  'file.count': '{n} עמ׳',
  'file.countPartial': '{n}/{total} עמ׳',
  'file.remove': 'הסרת הקובץ',
  'file.removeTitle': 'הסרת כל העמודים של הקובץ הזה',

  'pages.count': ({ n }) => (n === 1 ? 'עמוד אחד' : `${n} עמודים`),
  'status.selected': ({ n }) => (n === 1 ? 'עמוד אחד נבחר' : `${n} נבחרו`),
  'status.loading': 'טוען…',

  'toast.onlyPdf': 'כאן אפשר להוסיף רק קובצי PDF — כדי להוסיף תמונות, פתחו עמוד בעורך',
  'toast.couldntOpen': 'לא ניתן לפתוח את {names}',
  'toast.removedFile': '{name} הוסר',
  'toast.pageRemoved': 'העמוד הוסר',
  'toast.pagesRemoved': ({ n }) => (n === 1 ? 'עמוד אחד הוסר' : `${n} עמודים הוסרו`),
  'toast.undo': 'ביטול',
  'toast.exported': 'קובץ ה־PDF יוצא',

  'drop.pdfs': 'שחררו כדי להוסיף קובצי PDF',
  'drop.images': 'שחררו כדי להוסיף תמונות לעמוד הזה',

  'confirm.title': 'להתחיל מחדש?',
  'confirm.body': 'פעולה זו מסירה את כל העמודים והעריכות. הקבצים במכשיר שלכם לא יושפעו.',
  'confirm.cancel': 'ביטול',
  'confirm.ok': 'התחלה מחדש',

  'export.title': 'ייצוא PDF',
  'export.quality': 'איכות',
  'export.sub': '{pages} · בחרו איכות',
  'export.warn': 'חלק מהתווים בתיבות הטקסט אינם נתמכים בגופנים המובנים של PDF והוחלפו ב־„?”.',
  'export.hint': 'באפשרויות הדחוסות העמודים הופכים לתמונות, כך שלא ניתן לסמן או לחפש בהם טקסט.',
  'export.cancel': 'ביטול',
  'export.download': 'הורדה',
  'export.preparing': 'מכין…',
  'export.unavailable': 'לא זמין',
  'export.calculating': 'מחשב',
  'export.progress': 'מחשב גדלים… {done}/{total}',
  'export.larger': 'גדול מהמקור',

  'quality.original': 'מקורי',
  'quality.original.desc': 'ללא אובדן איכות — הטקסט והקישורים נשמרים',
  'quality.high': 'גבוהה',
  'quality.high.desc': 'חדה, מתאימה להדפסה',
  'quality.medium': 'בינונית',
  'quality.medium.desc': 'מתאימה למסך ולדוא״ל',
  'quality.low': 'נמוכה',
  'quality.low.desc': 'הקובץ הקטן ביותר, קריא על המסך',

  'font.sans': 'ללא תגים',
  'font.serif': 'עם תגים',
  'font.mono': 'רוחב קבוע',

  'ed.label': 'עורך עמודים',
  'ed.prev': 'העמוד הקודם',
  'ed.prevTitle': 'העמוד הקודם (PgUp)',
  'ed.next': 'העמוד הבא',
  'ed.nextTitle': 'העמוד הבא (PgDn)',
  'ed.pageNo': 'עמוד {n} מתוך {total}',
  'ed.addPage': 'עמוד',
  'ed.addPageTitle': 'הוספת עמוד ריק אחרי העמוד הזה, באותו גודל',
  'ed.text': 'טקסט',
  'ed.textTitle': 'הוספת תיבת טקסט, ואז לחיצה על העמוד כדי למקם אותה (T)',
  'ed.image': 'תמונה',
  'ed.imageTitle': 'הוספת תמונה (אפשר גם לגרור או להדביק)',
  'ed.undo': 'ביטול',
  'ed.undoTitle': 'ביטול (Ctrl+Z)',
  'ed.redo': 'ביצוע מחדש',
  'ed.redoTitle': 'ביצוע מחדש (Ctrl+Shift+Z)',
  'ed.zoomOut': 'הקטנת תצוגה',
  'ed.zoomOutTitle': 'הקטנת תצוגה (Ctrl+−)',
  'ed.zoomIn': 'הגדלת תצוגה',
  'ed.zoomInTitle': 'הגדלת תצוגה (Ctrl++)',
  'ed.fitTitle': 'התאמה לעמוד (Ctrl+0)',
  'ed.done': 'סיום',
  'ed.emptyHint': 'הוסיפו תיבת טקסט או תמונה. אפשר לגרור או להדביק תמונות ישירות לעמוד. לחיצה כפולה על טקסט לעריכה.',
  'ed.placeHint': 'לחצו על המקום בעמוד שבו תמוקם תיבת הטקסט, או גררו לרוחב כדי לקבוע גם את הרוחב שלה. Esc לביטול.',
  'ed.typeHere': 'הקלידו כאן',
  'ed.couldntRead': 'לא ניתן לקרוא את {name}',
  'ed.onlyImages': 'אפשר להוסיף לעמוד רק תמונות',

  'p.font': 'גופן',
  'p.size': 'גודל גופן',
  'p.sizeTitle': 'גודל גופן (נק׳)',
  'p.bold': 'מודגש',
  'p.italic': 'נטוי',
  'p.underline': 'קו תחתון',
  'p.color': 'צבע טקסט',
  'p.alignLeft': 'יישור לשמאל',
  'p.alignCenter': 'מרכוז',
  'p.alignRight': 'יישור לימין',
  'p.warn': 'חלק מהתווים לא נתמכים בייצוא ויופיעו כ־„?”',
  'p.warnTitle': 'הגופנים המובנים של PDF תומכים רק בתווים לטיניים',
  'p.fit': 'התאמה לעמוד',
  'p.fitTitle': 'שינוי גודל כך שהתמונה תיכנס כולה לעמוד',
  'p.fill': 'מילוי העמוד',
  'p.fillTitle': 'שינוי גודל כך שהתמונה תכסה את כל העמוד (ייתכן שהשוליים ייחתכו)',
  'p.orig': 'גודל מקורי',
  'p.origTitle': 'חזרה לגודל ולפרופורציות המקוריים של התמונה',
  'p.stretchHint': 'גרירת פינה עם Shift למתיחה',
  'p.centerH': 'מרכוז אופקי',
  'p.centerHTitle': 'מרכוז אופקי בעמוד',
  'p.centerV': 'מרכוז אנכי',
  'p.centerVTitle': 'מרכוז אנכי בעמוד',
  'p.forward': 'הבאה קדימה',
  'p.backward': 'שליחה אחורה',
  'p.duplicate': 'שכפול',
  'p.duplicateTitle': 'שכפול (Ctrl+D)',
  'p.delete': 'מחיקה',
  'p.deleteTitle': 'מחיקה (Del)',
};

const STRINGS = { en, he };

function initialLang() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && STRINGS[saved]) return saved;
  } catch {
    // storage unavailable (e.g. privacy mode)
  }
  const prefs = navigator.languages?.length ? navigator.languages : [navigator.language || 'en'];
  for (const l of prefs) {
    const base = l.toLowerCase().split('-')[0];
    if (base === 'he' || base === 'iw') return 'he';
    if (STRINGS[base]) return base;
  }
  return 'en';
}

let lang = initialLang();
const listeners = new Set();

export const getLang = () => lang;

export function t(key, vars = {}) {
  const s = STRINGS[lang][key] ?? en[key] ?? key;
  if (typeof s === 'function') return s(vars);
  return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? `{${k}}`));
}

// data-i18n -> textContent, data-i18n-html -> innerHTML (own strings only),
// data-i18n-title / -aria / -placeholder -> those attributes
export function translateDom(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-html]')) el.innerHTML = t(el.dataset.i18nHtml);
  for (const el of root.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
  for (const el of root.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria));
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder);
}

function applyDocument() {
  const info = LANGS.find((l) => l.id === lang);
  document.documentElement.lang = lang;
  document.documentElement.dir = info.dir;
  document.title = t('app.name');
  translateDom();
}

export function setLang(id) {
  if (!STRINGS[id] || id === lang) return;
  lang = id;
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // ignore
  }
  applyDocument();
  for (const fn of listeners) fn();
}

export function onLangChange(fn) {
  listeners.add(fn);
}

applyDocument();
