export const TABLE_THEMES = [
  { id: 'violet', name: 'Royal Velvet', felt: 0x2e1065, rail: 0x18102b, trim: 0xa78bfa },
  { id: 'emerald', name: 'Emerald Club', felt: 0x064e3b, rail: 0x1e1410, trim: 0xfbbf24 },
  { id: 'navy', name: 'Midnight Blue', felt: 0x0f2d52, rail: 0x0f172a, trim: 0x38bdf8 },
  { id: 'crimson', name: 'Crimson Lounge', felt: 0x6b1422, rail: 0x1c1012, trim: 0xfde047 },
];

export const CARD_BACKS = [
  { id: 'violet', name: 'Royal Violet', primary: '#4c1d95', accent: '#c4b5fd' },
  { id: 'emerald', name: 'Emerald Gold', primary: '#064e3b', accent: '#fbbf24' },
  { id: 'crimson', name: 'Crimson Ivory', primary: '#7f1d1d', accent: '#fde047' },
  { id: 'obsidian', name: 'Obsidian Silver', primary: '#18181b', accent: '#e2e8f0' },
];

const PREFS_KEY = 'rummy3d.themePrefs.v1';

export function getTableTheme(id) {
  return TABLE_THEMES.find((t) => t.id === id) || TABLE_THEMES[0];
}
export function getCardBack(id) {
  return CARD_BACKS.find((b) => b.id === id) || CARD_BACKS[0];
}
export function loadThemePrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    return { tableId: getTableTheme(p.tableId).id, backId: getCardBack(p.backId).id };
  } catch {
    return { tableId: TABLE_THEMES[0].id, backId: CARD_BACKS[0].id };
  }
}
export function saveThemePrefs(prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ tableId: getTableTheme(prefs.tableId).id, backId: getCardBack(prefs.backId).id }));
  } catch {}
}
