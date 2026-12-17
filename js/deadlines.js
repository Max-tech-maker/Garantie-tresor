// Fristen-Logik. Reine Funktionen, keine Rechtsberatung: die App berechnet nur Daten
// und zeigt immer die Grundlage der Berechnung an.
import { addDays, addMonths, diffDays, isValidISO, todayISO } from './dates.js';

export const DEADLINE_TYPES = {
  widerruf: 'Widerruf',
  rueckgabe: 'Rückgabe beim Händler',
  gewaehrleistung: 'Gewährleistung',
  garantie: 'Herstellergarantie',
};

// Wie lange die gesetzliche Gewährleistung läuft (in Monaten).
export const LEGAL_WARRANTY_OPTIONS = [
  { value: 24, label: '2 Jahre (Standard bei Neuware vom Händler)' },
  { value: 12, label: '1 Jahr (Gebrauchtware, vom Händler verkürzt)' },
  { value: 0, label: 'Keine (Privatkauf mit Ausschluss)' },
];

function toInt(v) {
  if (v === null || v === undefined || v === '') return 0;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/**
 * Berechnet alle Fristen eines Belegs.
 * receipt: { purchaseDate, channel: 'laden'|'online', deliveryDate, returnDays,
 *            legalWarrantyMonths, warrantyMonths }
 * Rückgabe: Array von { type, label, end, basis, start }
 */
export function computeDeadlines(receipt) {
  const out = [];
  if (!receipt || !isValidISO(receipt.purchaseDate)) return out;
  const online = receipt.channel === 'online';
  const delivery = online && isValidISO(receipt.deliveryDate) && receipt.deliveryDate >= receipt.purchaseDate
    ? receipt.deliveryDate : null;
  // Fristbeginn: bei Online-Käufen der Erhalt der Ware, sonst der Kauftag.
  const handover = delivery || receipt.purchaseDate;
  const handoverText = delivery ? 'Erhalt der Ware' : (online ? 'Kaufdatum (Lieferdatum fehlt)' : 'Kaufdatum');

  if (online) {
    out.push({
      type: 'widerruf',
      label: DEADLINE_TYPES.widerruf,
      start: handover,
      end: addDays(handover, 14),
      basis: `14 Tage ab ${handoverText} (gesetzliches Widerrufsrecht im Online-Handel, § 355 BGB). Hat der Händler nicht richtig über das Widerrufsrecht belehrt, kann die Frist länger sein.`,
    });
  }

  const ret = toInt(receipt.returnDays);
  if (ret > 0) {
    out.push({
      type: 'rueckgabe',
      label: DEADLINE_TYPES.rueckgabe,
      start: handover,
      end: addDays(handover, ret),
      basis: `${ret} Tage ab ${handoverText} (freiwillige Rückgabefrist des Händlers, wie von dir eingetragen).`,
    });
  }

  const legal = receipt.legalWarrantyMonths === undefined || receipt.legalWarrantyMonths === null || receipt.legalWarrantyMonths === ''
    ? 24 : toInt(receipt.legalWarrantyMonths);
  if (legal > 0) {
    out.push({
      type: 'gewaehrleistung',
      label: DEADLINE_TYPES.gewaehrleistung,
      start: handover,
      end: addMonths(handover, legal),
      basis: `${legal === 24 ? '2 Jahre' : legal === 12 ? '1 Jahr' : legal + ' Monate'} ab ${handoverText} (gesetzliche Gewährleistung, § 438 BGB).`,
    });
  }

  const g = toInt(receipt.warrantyMonths);
  if (g > 0) {
    out.push({
      type: 'garantie',
      label: DEADLINE_TYPES.garantie,
      start: receipt.purchaseDate,
      end: addMonths(receipt.purchaseDate, g),
      basis: `${g} Monate ab Kaufdatum (freiwillige Herstellergarantie, wie von dir eingetragen). Die genauen Bedingungen stehen in der Garantiekarte.`,
    });
  }
  return out;
}

/** Status einer Frist relativ zu heute. */
export function deadlineStatus(end, today = todayISO()) {
  const days = diffDays(today, end);
  if (days < 0) return { state: 'abgelaufen', days, text: 'abgelaufen' };
  if (days === 0) return { state: 'bald', days, text: 'endet heute' };
  if (days === 1) return { state: 'bald', days, text: 'endet morgen' };
  if (days <= 30) return { state: 'bald', days, text: `noch ${days} Tage` };
  return { state: 'aktiv', days, text: `noch ${days} Tage` };
}

/** Alle offenen Fristen über alle Belege, sortiert nach Ablaufdatum. */
export function upcomingDeadlines(receipts, today = todayISO(), withinDays = Infinity) {
  const list = [];
  for (const r of receipts) {
    for (const d of computeDeadlines(r)) {
      const st = deadlineStatus(d.end, today);
      if (st.days >= 0 && st.days <= withinDays) list.push({ receipt: r, deadline: d, status: st });
    }
  }
  list.sort((a, b) => (a.deadline.end < b.deadline.end ? -1 : a.deadline.end > b.deadline.end ? 1 : 0));
  return list;
}

/** Die wichtigste (nächste noch laufende) Frist eines Belegs. */
export function nextDeadline(receipt, today = todayISO()) {
  const open = computeDeadlines(receipt)
    .map(d => ({ deadline: d, status: deadlineStatus(d.end, today) }))
    .filter(x => x.status.days >= 0)
    .sort((a, b) => a.status.days - b.status.days);
  return open[0] || null;
}
