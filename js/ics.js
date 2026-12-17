// Kalender-Datei (.ics) für Fristen, mit Erinnerungen 30 und 7 Tage vorher.
import { addDays, formatDE, parseISO } from './dates.js';

function esc(s) {
  return String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

// Zeilen nach RFC 5545 auf 75 Bytes falten
function fold(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts = [];
  let cur = '';
  for (const ch of line) {
    const limit = parts.length ? 74 : 75;
    if (enc.encode(cur + ch).length > limit) { parts.push(cur); cur = ch; } else cur += ch;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

function compact(iso) {
  const { y, m, d } = parseISO(iso);
  return `${y}${String(m).padStart(2, '0')}${String(d).padStart(2, '0')}`;
}

function stamp(now) {
  return now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/**
 * events: [{ uid, end (ISO), title, description }]
 * alarms: Tage vorher, z. B. [30, 7]
 */
export function buildICS(events, { alarms = [30, 7], now = new Date() } = {}) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Garantie-Tresor//DE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];
  for (const ev of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${esc(ev.uid)}@garantie-tresor`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART;VALUE=DATE:${compact(ev.end)}`,
      `DTEND;VALUE=DATE:${compact(addDays(ev.end, 1))}`,
      `SUMMARY:${esc(ev.title)}`,
      `DESCRIPTION:${esc(ev.description)}`,
      'TRANSP:TRANSPARENT',
    );
    for (const days of alarms) {
      lines.push(
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${esc(`${ev.title} (in ${days} Tagen)`)}`,
        // N Tage vorher um 9:00 Uhr (Ganztagstermin beginnt um 0:00)
        `TRIGGER:-P${days > 1 ? `${days - 1}DT15H` : 'T15H'}`,
        'END:VALARM',
      );
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** Kalender-Einträge für die Fristen eines Belegs, übersichtlich mit einer Angabe pro Zeile */
export function deadlineEvents(receipt, deadlines) {
  const what = receipt.product || 'Beleg';
  const euro = c => (Number.isFinite(c) && c > 0 ? `${Math.floor(c / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${String(c % 100).padStart(2, '0')} €` : '');
  return deadlines.map(d => {
    const facts = [
      ['Produkt', what],
      ['Händler', receipt.merchant],
      ['Gekauft am', formatDE(receipt.purchaseDate)],
      ['Preis', euro(receipt.price)],
      ['Seriennummer', receipt.serialNumber],
    ].filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`);
    const description = [
      `${d.label} endet am ${formatDE(d.end)}`,
      '',
      ...facts,
      '',
      `Grundlage: ${d.basis}`,
      '',
      'Aus dem Garantie-Tresor. Keine Rechtsberatung.',
    ].join('\n');
    return { uid: `${receipt.id}-${d.type}`, end: d.end, title: `${d.label} endet: ${what}`, description };
  });
}
