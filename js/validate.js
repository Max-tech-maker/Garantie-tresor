// Prüft die Eingaben eines Belegs.
import { isValidISO, diffDays, todayISO } from './dates.js';

export function validateReceipt(d, today = todayISO()) {
  const errors = {};
  if (!d.product) errors.product = 'Bitte gib an, was du gekauft hast.';
  if (!d.purchaseDate) errors.purchaseDate = 'Bitte gib das Kaufdatum an.';
  else if (!isValidISO(d.purchaseDate)) errors.purchaseDate = 'Das Kaufdatum ist ungültig.';
  else if (d.purchaseDate > today) errors.purchaseDate = 'Das Kaufdatum liegt in der Zukunft.';
  else if (d.purchaseDate < '1990-01-01') errors.purchaseDate = 'Das Kaufdatum ist zu weit in der Vergangenheit.';
  if (d.priceRaw && d.price === null) errors.price = 'Bitte gib den Preis als Zahl an, z. B. 249,99.';
  else if (d.price !== null && d.price > 100000000) errors.price = 'Der Preis ist zu hoch.';
  if (d.channel === 'online' && d.deliveryDate) {
    if (!isValidISO(d.deliveryDate)) errors.deliveryDate = 'Das Lieferdatum ist ungültig.';
    else if (isValidISO(d.purchaseDate) && d.deliveryDate < d.purchaseDate) errors.deliveryDate = 'Das Lieferdatum liegt vor dem Kaufdatum.';
    else if (diffDays(today, d.deliveryDate) > 60) errors.deliveryDate = 'Das Lieferdatum liegt zu weit in der Zukunft.';
  }
  return errors;
}
