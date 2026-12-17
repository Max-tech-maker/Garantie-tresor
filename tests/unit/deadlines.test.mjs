import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeDeadlines, deadlineStatus, upcomingDeadlines, nextDeadline } from '../../js/deadlines.js';

const by = list => Object.fromEntries(list.map(d => [d.type, d]));

test('Kauf im Laden: nur Gewährleistung 2 Jahre', () => {
  const d = by(computeDeadlines({ purchaseDate: '2025-03-12', channel: 'laden' }));
  assert.deepEqual(Object.keys(d), ['gewaehrleistung']);
  assert.equal(d.gewaehrleistung.end, '2027-03-12');
  assert.match(d.gewaehrleistung.basis, /2 Jahre ab Kaufdatum/);
});

test('Online-Kauf: Widerruf ab Lieferung, Gewährleistung ab Lieferung', () => {
  const d = by(computeDeadlines({ purchaseDate: '2026-12-01', deliveryDate: '2026-12-04', channel: 'online' }));
  assert.equal(d.widerruf.end, '2026-12-18');
  assert.equal(d.gewaehrleistung.end, '2028-12-04');
  assert.match(d.widerruf.basis, /Erhalt der Ware/);
});

test('Online-Kauf ohne Lieferdatum nutzt Kaufdatum und sagt das', () => {
  const d = by(computeDeadlines({ purchaseDate: '2026-12-01', channel: 'online' }));
  assert.equal(d.widerruf.end, '2026-12-15');
  assert.match(d.widerruf.basis, /Lieferdatum fehlt/);
});

test('Lieferdatum vor Kaufdatum wird ignoriert', () => {
  const d = by(computeDeadlines({ purchaseDate: '2026-12-10', deliveryDate: '2026-12-01', channel: 'online' }));
  assert.equal(d.widerruf.end, '2026-12-24');
});

test('Lieferdatum wird bei Ladenkauf ignoriert', () => {
  const d = by(computeDeadlines({ purchaseDate: '2026-12-10', deliveryDate: '2026-12-20', channel: 'laden' }));
  assert.equal(d.gewaehrleistung.end, '2028-12-10');
  assert.equal(d.widerruf, undefined);
});

test('Händler-Rückgabe und Herstellergarantie', () => {
  const d = by(computeDeadlines({ purchaseDate: '2026-01-31', channel: 'laden', returnDays: 30, warrantyMonths: 36 }));
  assert.equal(d.rueckgabe.end, '2026-03-02');
  assert.equal(d.garantie.end, '2029-01-31');
  assert.equal(computeDeadlines({ purchaseDate: '2026-01-31', returnDays: '365' }).find(x => x.type === 'rueckgabe').end, '2027-01-31');
});

test('Gewährleistung 1 Jahr / keine', () => {
  assert.equal(by(computeDeadlines({ purchaseDate: '2026-05-05', legalWarrantyMonths: 12 })).gewaehrleistung.end, '2027-05-05');
  assert.equal(by(computeDeadlines({ purchaseDate: '2026-05-05', legalWarrantyMonths: 0 })).gewaehrleistung, undefined);
  assert.equal(by(computeDeadlines({ purchaseDate: '2026-05-05', legalWarrantyMonths: '' })).gewaehrleistung.end, '2028-05-05');
});

test('ungültige Eingaben ergeben keine Fristen und keine Fehler', () => {
  assert.deepEqual(computeDeadlines(null), []);
  assert.deepEqual(computeDeadlines({}), []);
  assert.deepEqual(computeDeadlines({ purchaseDate: '2026-02-30' }), []);
  const d = by(computeDeadlines({ purchaseDate: '2026-05-05', returnDays: -5, warrantyMonths: 'abc' }));
  assert.equal(d.rueckgabe, undefined);
  assert.equal(d.garantie, undefined);
});

test('Status relativ zu heute', () => {
  assert.equal(deadlineStatus('2026-12-17', '2026-12-17').text, 'endet heute');
  assert.equal(deadlineStatus('2026-12-18', '2026-12-17').text, 'endet morgen');
  assert.equal(deadlineStatus('2027-01-16', '2026-12-17').state, 'bald');
  assert.equal(deadlineStatus('2027-01-17', '2026-12-17').state, 'aktiv');
  assert.equal(deadlineStatus('2026-12-16', '2026-12-17').state, 'abgelaufen');
});

test('upcomingDeadlines sortiert und filtert abgelaufene', () => {
  const rs = [
    { id: 'a', purchaseDate: '2025-01-10' },
    { id: 'b', purchaseDate: '2026-12-10', channel: 'online' },
    { id: 'c', purchaseDate: '2020-01-01' },
  ];
  const list = upcomingDeadlines(rs, '2026-12-17');
  assert.deepEqual(list.map(x => `${x.receipt.id}:${x.deadline.type}`), ['b:widerruf', 'a:gewaehrleistung', 'b:gewaehrleistung']);
  assert.equal(nextDeadline(rs[2], '2026-12-17'), null);
  assert.equal(nextDeadline(rs[1], '2026-12-17').deadline.type, 'widerruf');
});
