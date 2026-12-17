// Liest Händler, Datum, Betrag und Produktzeilen aus erkanntem Bon-Text.
// Der Nutzer bestätigt oder korrigiert die Vorschläge immer selbst.
import { isValidISO, toISO, todayISO, MONATE } from './dates.js';

export const CATEGORIES = [
  'Elektronik', 'Haushaltsgeräte', 'Möbel', 'Kleidung & Schuhe', 'Werkzeug & Garten',
  'Sport & Freizeit', 'Spielzeug', 'Auto & Fahrrad', 'Sonstiges',
];

const MERCHANTS = [
  ['MediaMarkt', /media\s*-?\s*markt/i], ['Saturn', /\bsaturn\b/i], ['Amazon', /amazon/i],
  ['IKEA', /\bikea\b/i], ['OTTO', /\botto\b(?!\s*normal)/i], ['Lidl', /\blidl\b/i], ['ALDI', /\baldi\b/i],
  ['dm', /\bdm[\s-]*drogerie/i], ['Rossmann', /rossmann/i], ['REWE', /\brewe\b/i], ['EDEKA', /\bedeka\b/i],
  ['Kaufland', /kaufland/i], ['OBI', /\bobi\b/i], ['BAUHAUS', /\bbauhaus\b/i], ['HORNBACH', /hornbach/i],
  ['Apple', /\bapple\b/i], ['Cyberport', /cyberport/i], ['notebooksbilliger.de', /notebooksbilliger/i],
  ['expert', /\bexpert\b/i], ['EURONICS', /euronics/i], ['Zalando', /zalando/i], ['Decathlon', /decathlon/i],
  ['Thalia', /thalia/i], ['Douglas', /douglas/i], ['H&M', /\bh\s*&\s*m\b/i], ['toom', /\btoom\b/i],
  ['Müller', /\bm(ü|ue|u)ller\b/i], ['Conrad', /\bconrad\b/i], ['Tchibo', /tchibo/i], ['Galeria', /galeria/i],
  ['XXXLutz', /xxx\s*lutz/i], ['POCO', /\bpoco\b/i], ['Höffner', /h(ö|oe)ffner/i], ['Netto', /\bnetto\s+marken/i],
  ['Penny', /\bpenny\b/i], ['Fressnapf', /fressnapf/i], ['JYSK', /\bjysk\b/i], ['Bosch', /\bbosch\b/i],
  ['Samsung', /\bsamsung\b/i], ['Otto Office', /otto\s*office/i], ['Globus', /\bglobus\b/i], ['Real', /\breal,-/i],
];

const CATEGORY_HINTS = [
  ['Elektronik', /(tv|fernseh|laptop|notebook|handy|smartphone|iphone|ipad|tablet|kopfh(ö|oe)rer|headphone|airpods|kamera|camera|monitor|drucker|konsole|playstation|xbox|nintendo|lautsprecher|speaker|router|smartwatch|watch|ssd|festplatte|pc\b|computer|beamer|ladeger(ä|ae)t|powerbank)/i],
  ['Haushaltsgeräte', /(waschmaschine|trockner|k(ü|ue)hlschrank|gefrier|sp(ü|ue)lmaschine|geschirrsp(ü|ue)ler|staubsauger|sauger|kaffee|espresso|wasserkocher|toaster|mikrowelle|backofen|herd|mixer|k(ü|ue)chenmaschine|airfryer|hei(ß|ss)luft|f(ö|oe)n|b(ü|ue)geleisen|rasierer|zahnb(ü|ue)rste)/i],
  ['Möbel', /(sofa|couch|tisch|stuhl|regal|schrank|bett|matratze|kommode|sessel|lampe|leuchte)/i],
  ['Kleidung & Schuhe', /(jacke|hose|schuh|sneaker|stiefel|shirt|pullover|kleid|mantel)/i],
  ['Werkzeug & Garten', /(bohr|akkuschrauber|s(ä|ae)ge|werkzeug|rasenm(ä|ae)her|m(ä|ae)her|hochdruck|grill|schleif|leiter)/i],
  ['Sport & Freizeit', /(fahrrad|e-bike|ebike|zelt|ski|laufband|hantel|rucksack)/i],
  ['Spielzeug', /(lego|spielzeug|puppe|playmobil)/i],
];

const MONTH_MAP = Object.fromEntries(MONATE.map((m, i) => [m.toLowerCase(), i + 1]));
Object.assign(MONTH_MAP, { 'maerz': 3, 'marz': 3, 'jan': 1, 'feb': 2, 'mär': 3, 'apr': 4, 'jun': 6, 'jul': 7, 'aug': 8, 'sep': 9, 'sept': 9, 'okt': 10, 'nov': 11, 'dez': 12 });

function validDate(y, m, d) {
  if (y < 100) y += 2000;
  const s = toISO(y, m, d);
  return isValidISO(s) ? s : null;
}

/** Findet alle Datumsangaben im Text (in Reihenfolge). */
export function findDates(text) {
  const found = [];
  const t = String(text || '');
  let m;
  // 12.03.2026 / 12.03.26 / 12/03/2026 / 12-03-2026 (auch mit Leerzeichen durch OCR)
  // (^|\D) statt Lookbehind, damit es auch auf älteren iPhones (vor iOS 16.4) läuft
  const re1 = /(^|\D)(\d{1,2})\s?[./-]\s?(\d{1,2})\s?[./-]\s?(\d{4}|\d{2})(?!\d)/g;
  while ((m = re1.exec(t))) {
    const s = validDate(+m[4], +m[3], +m[2]);
    if (s) found.push({ index: m.index + m[1].length, date: s });
  }
  // 2026-03-12
  const re2 = /(^|\D)(\d{4})-(\d{2})-(\d{2})(?!\d)/g;
  while ((m = re2.exec(t))) {
    const s = validDate(+m[2], +m[3], +m[4]);
    if (s) found.push({ index: m.index + m[1].length, date: s });
  }
  // 12. März 2026
  const re3 = /(^|\D)(\d{1,2})\.?\s+([A-Za-zÄÖÜäöü]{3,9})\.?\s+(\d{4})(?!\d)/g;
  while ((m = re3.exec(t))) {
    const mon = MONTH_MAP[m[3].toLowerCase()];
    if (!mon) continue;
    const s = validDate(+m[4], mon, +m[2]);
    if (s) found.push({ index: m.index + m[1].length, date: s });
  }
  found.sort((a, b) => a.index - b.index);
  return found.map(f => f.date);
}

/** Wählt das wahrscheinlichste Kaufdatum: erstes plausibles Datum, nicht in der Zukunft. */
export function guessDate(text, today = todayISO()) {
  const lines = String(text || '').split(/\r?\n/);
  // Zuerst Zeilen mit Schlüsselwörtern wie "Datum" oder "Rechnungsdatum"
  for (const line of lines) {
    if (/(rechnungs|kauf|beleg|bestell)?datum|date/i.test(line) && !/liefer|f(ä|ae)llig|mhd|haltbar/i.test(line)) {
      const ds = findDates(line).filter(d => d <= today && d >= '2000-01-01');
      if (ds.length) return ds[0];
    }
  }
  const all = findDates(text).filter(d => d <= today && d >= '2000-01-01');
  return all[0] || null;
}

/** Wandelt "1.299,00" / "1299.00" / "12,99" / "12.99" / "1 299,00" in Cent um. */
export function parseAmount(raw) {
  if (raw === null || raw === undefined) return null;
  let s = String(raw).trim().replace(/[€\s]|EUR/gi, '');
  if (!s) return null;
  s = s.replace(/^-/, '');
  let m = /^(\d{1,3}(?:[.\s']\d{3})+|\d+)[,](\d{2})$/.exec(s);
  if (m) return parseInt(m[1].replace(/[.\s']/g, ''), 10) * 100 + parseInt(m[2], 10);
  m = /^(\d{1,3}(?:[,\s']\d{3})+|\d+)[.](\d{2})$/.exec(s);
  if (m) return parseInt(m[1].replace(/[,\s']/g, ''), 10) * 100 + parseInt(m[2], 10);
  m = /^(\d+)[,.](\d)$/.exec(s);
  if (m) return parseInt(m[1], 10) * 100 + parseInt(m[2], 10) * 10;
  m = /^\d+$/.exec(s);
  if (m) return parseInt(s, 10) * 100;
  return null;
}

const AMOUNT_RE = /(^|[^\d.,])(\d{1,3}(?:\.\d{3})+,\d{2}|\d+,\d{2}|\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2})(?![\d])/g;

function amountsInLine(line) {
  const res = [];
  let m;
  AMOUNT_RE.lastIndex = 0;
  while ((m = AMOUNT_RE.exec(line))) {
    const c = parseAmount(m[2]);
    if (c !== null) res.push(c);
  }
  return res;
}

const TOTAL_WORDS = /(summe|gesamt|total|zu\s*zahlen|endbetrag|rechnungsbetrag|betrag|zahlbetrag|bar\s*bezahlt|ec[-\s]*karte|kartenzahlung)/i;
const NOT_TOTAL = /(mwst|ust|netto|steuer|r(ü|ue)ckgeld|gegeben|zwischensumme|rabatt|ersparnis|gespart|pfand|tax)/i;

/** Gesamtbetrag in Cent oder null. */
export function guessTotal(text) {
  const lines = String(text || '').split(/\r?\n/);
  const strong = [];
  for (const line of lines) {
    if (TOTAL_WORDS.test(line) && !NOT_TOTAL.test(line)) {
      const a = amountsInLine(line);
      if (a.length) strong.push(a[a.length - 1]);
    }
  }
  // Bei mehreren Treffern (z. B. "Summe" und "EC-Karte") gewinnt der größte Betrag.
  if (strong.length) return Math.max(...strong);
  let best = null;
  for (const line of lines) {
    if (NOT_TOTAL.test(line)) continue;
    for (const a of amountsInLine(line)) if (best === null || a > best) best = a;
  }
  return best;
}

/** Händlername erraten. */
export function guessMerchant(text) {
  const t = String(text || '');
  for (const [name, re] of MERCHANTS) if (re.test(t)) return name;
  const lines = t.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  // Firmenname mit Rechtsform (z. B. "Elektro Huber GmbH")
  for (const line of lines.slice(0, 12)) {
    const m = /^(.{2,60}?\b(?:GmbH(?:\s*&\s*Co\.?\s*KG)?|AG|KG|OHG|e\.\s?K\.|UG|SE|Ltd\.?|Inc\.?))(?=$|[\s,;])/i.exec(line);
    if (m && !amountsInLine(line).length) return m[1].trim();
  }
  for (const line of lines.slice(0, 6)) {
    if (amountsInLine(line).length) continue;
    const letters = (line.match(/[A-Za-zÄÖÜäöüß]/g) || []).length;
    if (letters < 3) continue;
    if (/(str\.|straße|strasse|weg\b|platz\b|allee|\b\d{5}\b|tel|fax|www\.|http|@|ust|steuer|rechnung|kassenbon|beleg|datum|filiale|willkommen|danke)/i.test(line)) continue;
    if (findDates(line).length) continue;
    return line.replace(/[^\p{L}\p{N}&.,'\- ]/gu, '').trim().slice(0, 60) || null;
  }
  return null;
}

/** Produktzeilen: Zeilen mit Text und Preis, ohne Summen/Steuern. */
export function guessProducts(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || TOTAL_WORDS.test(line) || NOT_TOTAL.test(line)) continue;
    const amounts = amountsInLine(line);
    if (!amounts.length) continue;
    const name = line.replace(AMOUNT_RE, '$1').replace(/\b(EUR|€|[AB]\b|\d+\s*x|stk\.?|st\.?)\b/gi, '').replace(/[*#|_=]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    const letters = (name.match(/[A-Za-zÄÖÜäöüß]/g) || []).length;
    if (letters < 3 || findDates(line).length) continue;
    out.push({ name: name.slice(0, 80), price: amounts[amounts.length - 1] });
  }
  return out;
}

export function guessCategory(text) {
  const t = String(text || '');
  for (const [cat, re] of CATEGORY_HINTS) if (re.test(t)) return cat;
  return null;
}

/** Erkennt typische Online-Rechnungen. */
export function guessChannel(text) {
  return /(bestellnummer|bestell-nr|order|lieferadresse|versand|lieferung|online|www\.|\.de\b|\.com\b)/i.test(String(text || '')) ? 'online' : 'laden';
}

/** Hauptfunktion: alle Vorschläge aus dem Text. */
export function parseReceiptText(text, today = todayISO()) {
  const products = guessProducts(text);
  // Teuerstes Produkt als Vorschlag (bei Garantie geht es meist um das teure Gerät)
  const main = products.slice().sort((a, b) => b.price - a.price)[0];
  return {
    merchant: guessMerchant(text),
    purchaseDate: guessDate(text, today),
    total: guessTotal(text),
    products,
    product: main ? main.name : null,
    category: (main && guessCategory(main.name)) || guessCategory(text),
    channel: guessChannel(text),
  };
}

/** Cent -> "1.299,00 €" */
export function formatEuro(cents) {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return '';
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const euros = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${neg ? '-' : ''}${euros},${String(abs % 100).padStart(2, '0')} €`;
}
