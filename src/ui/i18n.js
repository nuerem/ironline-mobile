// Call of Forces ships English-only UI copy. tr() stays as the shared text hook
// so HUD, menu and test fixtures keep one stable boundary if copy is edited later.
const TITLE = 'Call of Forces — Tactical FPS';

export function initLanguage() {
  const doc = globalThis.document;
  if (!doc) return;
  if (doc.documentElement) doc.documentElement.lang = 'en';
  doc.title = TITLE;
}

export function tr(text) {
  return text;
}
