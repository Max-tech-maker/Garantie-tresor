// Datums-Hilfen. Alle Daten werden als 'YYYY-MM-DD' (lokales Kalenderdatum) gespeichert,
// damit es keine Zeitzonen-Verschiebungen gibt.

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidISO(s) {
  if (typeof s !== 'string') return false;
  const m = ISO.exec(s);
  if (!m) return false;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12 || d < 1) return false;
  return d <= daysInMonth(y, mo);
}

export function daysInMonth(y, m) {
  // m: 1-12
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function toISO(y, m, d) {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function parseISO(s) {
  const m = ISO.exec(s);
  if (!m) throw new Error('Ungültiges Datum: ' + s);
  return { y: +m[1], m: +m[2], d: +m[3] };
}

export function todayISO(now = new Date()) {
  return toISO(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

// Tage addieren (kalendarisch, ohne Zeitzonen-Effekte)
export function addDays(s, n) {
  const { y, m, d } = parseISO(s);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return toISO(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

// Monate addieren. Gibt es den Tag im Zielmonat nicht (z. B. 31.), gilt der letzte Tag
// des Monats (entspricht § 188 Abs. 3 BGB).
export function addMonths(s, n) {
  const { y, m, d } = parseISO(s);
  const total = (m - 1) + n;
  const ny = y + Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12 + 1;
  return toISO(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

// Differenz in Tagen: b - a
export function diffDays(a, b) {
  const pa = parseISO(a), pb = parseISO(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 86400000);
}

const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

export function formatDE(s) {
  if (!isValidISO(s)) return '';
  const { y, m, d } = parseISO(s);
  return `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}.${y}`;
}

export function formatLongDE(s) {
  if (!isValidISO(s)) return '';
  const { y, m, d } = parseISO(s);
  return `${d}. ${MONATE[m - 1]} ${y}`;
}

export { MONATE };
