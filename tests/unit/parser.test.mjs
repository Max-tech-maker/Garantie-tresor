import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAmount, guessTotal, guessDate, findDates, guessMerchant, parseReceiptText, formatEuro, guessProducts } from '../../js/parser.js';

const BON_MEDIAMARKT = `MediaMarkt
Media Markt TV-HiFi-Elektro GmbH
Musterstraße 12
80331 München
Tel. 089 123456
SAMSUNG GALAXY S24 128GB   799,00 A
USB-C LADEKABEL             19,99 A
SUMME EUR                  818,99
EC-Karte                   818,99
MwSt 19% A  130,76  Netto 688,23
Datum: 14.11.2026 15:32  Bon 4711
Vielen Dank für Ihren Einkauf`;

const BON_IKEA = `IKEA Deutschland GmbH & Co. KG
Einrichtungshaus Berlin
KALLAX Regal weiss       79,99
2 x Teelichter            3,98
Zwischensumme            83,97
Gesamt                   83,97
Gegeben bar             100,00
Rückgeld                 16,03
12.10.26 11:04`;

const RECHNUNG_ONLINE = `Rechnung
Bestellnummer: 304-1234567-1234567
Rechnungsdatum 03.12.2026
Lieferdatum 05.12.2026
Artikel: Sony WH-1000XM5 Kopfhörer   1 Stk. 299,00 €
Versand 0,00 €
Gesamtbetrag 299,00 €
enthaltene USt 47,74 €
www.beispielshop.de`;

test('parseAmount', () => {
  assert.equal(parseAmount('12,99'), 1299);
  assert.equal(parseAmount('1.299,00'), 129900);
  assert.equal(parseAmount('1299.00'), 129900);
  assert.equal(parseAmount('1,299.00'), 129900);
  assert.equal(parseAmount('1 299,00 €'), 129900);
  assert.equal(parseAmount('12,9'), 1290);
  assert.equal(parseAmount('15'), 1500);
  assert.equal(parseAmount('15 €'), 1500);
  assert.equal(parseAmount('EUR 9,99'), 999);
  assert.equal(parseAmount('abc'), null);
  assert.equal(parseAmount(''), null);
  assert.equal(parseAmount('12,345'), null);
});

test('findDates erkennt deutsche Formate', () => {
  assert.deepEqual(findDates('am 14.11.2026 und 1.2.26'), ['2026-11-14', '2026-02-01']);
  assert.deepEqual(findDates('2026-03-12'), ['2026-03-12']);
  assert.deepEqual(findDates('12. März 2026'), ['2026-03-12']);
  assert.deepEqual(findDates('31.02.2026'), []);
  assert.deepEqual(findDates('Tel 089 12.34.5678'), []);
});

test('MediaMarkt-Bon', () => {
  const r = parseReceiptText(BON_MEDIAMARKT, '2026-12-17');
  assert.equal(r.merchant, 'MediaMarkt');
  assert.equal(r.purchaseDate, '2026-11-14');
  assert.equal(r.total, 81899);
  assert.match(r.product, /SAMSUNG GALAXY S24/);
  assert.equal(r.category, 'Elektronik');
  assert.equal(r.channel, 'laden');
});

test('IKEA-Bon: Rückgeld und Gegeben zählen nicht als Summe', () => {
  const r = parseReceiptText(BON_IKEA, '2026-12-17');
  assert.equal(r.merchant, 'IKEA');
  assert.equal(r.total, 8397);
  assert.equal(r.purchaseDate, '2026-10-12');
  assert.match(r.product, /KALLAX/);
});

test('Online-Rechnung: Rechnungsdatum vor Lieferdatum, Kanal online', () => {
  const r = parseReceiptText(RECHNUNG_ONLINE, '2026-12-17');
  assert.equal(r.purchaseDate, '2026-12-03');
  assert.equal(r.total, 29900);
  assert.equal(r.channel, 'online');
  assert.equal(r.category, 'Elektronik');
});

test('Zukunftsdaten werden nicht als Kaufdatum gewählt', () => {
  assert.equal(guessDate('Garantie bis 01.01.2030\nGekauft 02.02.2026', '2026-12-17'), '2026-02-02');
});

test('leerer oder kaputter Text wirft keine Fehler', () => {
  const r = parseReceiptText('', '2026-12-17');
  assert.equal(r.merchant, null);
  assert.equal(r.total, null);
  assert.equal(r.purchaseDate, null);
  assert.deepEqual(r.products, []);
  assert.doesNotThrow(() => parseReceiptText('%%%\n@@@ 12,,99 ..', '2026-12-17'));
  assert.doesNotThrow(() => parseReceiptText(undefined));
});

test('Händler ohne bekannte Marke: erste sinnvolle Zeile', () => {
  assert.equal(guessMerchant('Elektro Huber\nHauptstraße 5\n12345 Ort'), 'Elektro Huber');
});

test('Händler aus Firmenname mit Rechtsform, keine Artikelzeile', () => {
  assert.equal(guessMerchant('Rechnung\nBeispielshop GmbH, www.beispielshop.de\nArtikel 299,00 €'), 'Beispielshop GmbH');
  assert.equal(guessMerchant('Sony Kopfhörer 1 Stk. 299,00\nHaus Weber'), 'Haus Weber');
});

test('guessTotal ohne Schlüsselwort nimmt den größten Betrag', () => {
  assert.equal(guessTotal('Kabel 9,99\nAdapter 14,50'), 1450);
});

test('guessProducts ignoriert Summen und Steuern', () => {
  const p = guessProducts(BON_MEDIAMARKT).map(x => x.name);
  assert.equal(p.length, 2);
  assert.ok(!p.some(x => /summe|mwst|ec-karte/i.test(x)));
});

test('formatEuro', () => {
  assert.equal(formatEuro(129900), '1.299,00 €');
  assert.equal(formatEuro(5), '0,05 €');
  assert.equal(formatEuro(null), '');
  assert.equal(formatEuro(123456789), '1.234.567,89 €');
});

test('mehrere Beträge und Daten direkt hintereinander', () => {
  assert.equal(guessTotal('A 12,99 13,99\nB 1.299,00'), 129900);
  assert.deepEqual(findDates('14.11.2026/15.11.2026'), ['2026-11-14', '2026-11-15']);
  assert.equal(guessProducts('Kabel 9,99 A').map(p => p.name)[0], 'Kabel');
});
