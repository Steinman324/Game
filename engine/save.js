const KEY = 'liminal_save_v1';

export function loadSave() {
  try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
}

export function writeSave(data) {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {}
}

export function clearSave() {
  try { localStorage.removeItem(KEY); } catch {}
}
