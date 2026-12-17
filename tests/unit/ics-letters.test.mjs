import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildICS, deadlineEvents } from '../../js/ics.js';
import { buildLetter, suggestLetters, LETTER_TYPES } from '../../js/letters.js';
import { computeDeadlines, deadlineStatus } from '../../js/deadlines.js';
import { validateReceipt } from '../../js/validate.js';

const receipt = { id: 'r1', product: 'Waschmaschine, Bosch; Serie 6', merchant: 'MediaMarkt', purchaseDate: '2026-03-12', price: 64900, channel: 'laden', warrantyMonths: 60, serialNumber: 'SN-123' };

test('ICS: gültige Struktur, Alarme, Escaping, CRLF', () => {
  const ics = buildICS(deadlineEvents(receipt, computeDeadlines(receipt)), { now: new Date('2026-12-17T10:00:00Z') });
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
  assert.equal((ics.match(/BEGIN:VALARM/g) || []).length, 4);
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20280312'));
  assert.ok(ics.includes('DTEND;VALUE=DATE:20280313'));
  assert.ok(ics.includes('TRIGGER:-P29DT15H'));
  assert.ok(ics.includes('TRIGGER:-P6DT15H'));
  assert.ok(ics.includes('Waschmaschine\\, Bosch\\; Serie 6'));
  assert.ok(ics.includes('DTSTAMP:20261217T100000Z'));
  for (const line of ics.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, 'Zeile zu lang: ' + line);
  assert.ok(!/[^\r]\n/.test(ics), 'nur CRLF');
});

test('ICS: 1 Tag vorher', () => {
  const ics = buildICS([{ uid: 'x', end: '2027-01-01', title: 't', description: 'd' }], { alarms: [1] });
  assert.ok(ics.includes('TRIGGER:-PT15H'));
});

test('Briefe: alle Typen enthalten Produkt, Datum, Absender', () => {
  const profile = { name: 'Max Muster', street: 'Hauptstr. 1', city: '10115 Berlin', email: 'max@example.org' };
  for (const type of Object.keys(LETTER_TYPES)) {
    const l = buildLetter(type, receipt, { defect: 'Trommel dreht nicht', since: '2026-12-01', serial: 'SN-123' }, profile, { name: 'MediaMarkt', address: 'Str. 2\n80331 München' }, '2026-12-17');
    assert.match(l.full, /Max Muster/);
    assert.match(l.full, /Waschmaschine/);
    assert.match(l.dateLine, /^Berlin, 17\.12\.2026$/);
    assert.match(l.full, /Mit freundlichen Grüßen/);
    assert.ok(!l.full.includes('undefined'), type);
    assert.ok(!l.full.includes('null'), type);
  }
  const m = buildLetter('maengel', receipt, { defect: 'x', deadlineDays: 14, wish: 'Reparatur' }, profile, {}, '2026-12-17');
  assert.match(m.body, /bis zum 31\.12\.2026/);
  assert.match(m.body, /Reparatur der Ware/);
  assert.match(m.body, /649,00 €/);
  const g = buildLetter('garantie', receipt, { defect: 'x', serial: 'SN-123' }, profile, {}, '2026-12-17');
  assert.match(g.subject, /SN-123/);
});

test('Briefe: fehlende Angaben werden zu Platzhaltern statt Fehlern', () => {
  const l = buildLetter('maengel', { purchaseDate: '' }, {}, {}, {}, '2026-12-17');
  assert.match(l.full, /\[Dein Name\]/);
  assert.match(l.full, /\[Kaufdatum\]/);
  assert.ok(!l.full.includes('undefined'));
  assert.throws(() => buildLetter('quatsch', receipt));
});

test('Brief-Auswahl zeigt Fristen, keine Bewertung', () => {
  const s = suggestLetters(receipt, computeDeadlines(receipt), end => deadlineStatus(end, '2026-12-17'));
  assert.deepEqual(s.map(x => x.type), ['widerruf', 'maengel', 'garantie']);
  assert.equal(s[0].open, false);
  assert.equal(s[1].open, true);
  assert.match(s[1].note, /läuft bis 12\.03\.2028/);
});

test('validateReceipt', () => {
  const ok = { product: 'TV', purchaseDate: '2026-12-01', price: 100, priceRaw: '1', channel: 'laden' };
  assert.deepEqual(validateReceipt(ok, '2026-12-17'), {});
  assert.ok(validateReceipt({ ...ok, product: '' }, '2026-12-17').product);
  assert.ok(validateReceipt({ ...ok, purchaseDate: '2026-12-18' }, '2026-12-17').purchaseDate);
  assert.ok(validateReceipt({ ...ok, purchaseDate: '' }, '2026-12-17').purchaseDate);
  assert.ok(validateReceipt({ ...ok, price: null, priceRaw: 'abc' }, '2026-12-17').price);
  assert.ok(validateReceipt({ ...ok, channel: 'online', deliveryDate: '2026-11-01' }, '2026-12-17').deliveryDate);
  assert.deepEqual(validateReceipt({ ...ok, channel: 'online', deliveryDate: '2026-12-20' }, '2026-12-17'), {});
});

test('Kalender-Notiz ist gegliedert: eine Angabe pro Zeile, Absätze', () => {
  const [ev] = deadlineEvents({ id: 'x', product: 'Airfryer', merchant: 'MediaMarkt', purchaseDate: '2026-11-14', price: 27899, serialNumber: 'S1' }, computeDeadlines({ purchaseDate: '2026-11-14' }));
  const lines = ev.description.split('\n');
  assert.deepEqual(lines.slice(0, 7), ['Gewährleistung endet am 14.11.2028', '', 'Produkt: Airfryer', 'Händler: MediaMarkt', 'Gekauft am: 14.11.2026', 'Preis: 278,99 €', 'Seriennummer: S1']);
  assert.equal(lines[7], '');
  assert.match(lines[8], /^Grundlage: /);
  const [ev2] = deadlineEvents({ id: 'y', purchaseDate: '2026-11-14' }, computeDeadlines({ purchaseDate: '2026-11-14' }));
  assert.ok(!ev2.description.includes('Händler'));
  assert.ok(ev2.description.includes('Produkt: Beleg'));
  const ics = buildICS([ev]);
  assert.ok(ics.replace(/\r\n /g, '').includes('Produkt: Airfryer\\nHändler: MediaMarkt'));
});
