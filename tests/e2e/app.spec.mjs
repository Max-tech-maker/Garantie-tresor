import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readFile } from 'node:fs/promises';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const NOW = new Date('2026-12-17T10:00:00+01:00');

// Jeder Test: feste Uhrzeit, JS-Fehler lassen den Test scheitern
let errors = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push(m.text()); });
  await page.clock.setFixedTime(NOW);
});

test.afterEach(async ({ page }) => {
  expect(errors, 'Keine JavaScript-Fehler').toEqual([]);
  // Nichts darf breiter als der iPhone-Bildschirm sein
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth).catch(() => 0);
  expect(overflow, 'kein seitliches Scrollen').toBeLessThanOrEqual(0);
});

async function addManual(page, { product, merchant = '', date = '2026-12-01', price = '', online = false, delivery = '', warranty = '', returnDays = '' }) {
  await page.goto('./#neu');
  await page.getByRole('button', { name: 'Ohne Beleg von Hand eintragen' }).click();
  await page.locator('#f-product').fill(product);
  if (merchant) await page.locator('#f-merchant').fill(merchant);
  await page.locator('#f-purchaseDate').fill(date);
  if (price) await page.locator('#f-price').fill(price);
  if (online) {
    await page.getByRole('button', { name: 'Online', exact: true }).click();
    if (delivery) await page.locator('#f-deliveryDate').fill(delivery);
  }
  if (warranty) await page.locator('#f-warrantyMonths').selectOption(warranty);
  if (returnDays) await page.locator('#f-returnDays').selectOption(returnDays);
  await page.getByRole('button', { name: 'Beleg speichern' }).click();
  await expect(page).toHaveURL(/#beleg\//);
}

test('Startseite zeigt Einstieg, wenn der Tresor leer ist', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('Nie wieder einen Garantiefall verlieren.')).toBeVisible();
  await expect(page.getByRole('link', { name: /Ersten Beleg erfassen/ })).toBeVisible();
  await expect(page.locator('#backBtn')).toBeHidden();
  await page.getByRole('link', { name: 'Tresor', exact: true }).click();
  await expect(page.getByText('Dein Tresor ist noch leer')).toBeVisible();
});

test('Foto vom Kassenbon: Texterkennung füllt Händler, Datum und Betrag', async ({ page }) => {
  await page.goto('./#neu');
  await page.locator('#fileInput').setInputFiles(path.join(fixtures, 'bon.jpg'));
  await expect(page.locator('#rform')).toBeVisible({ timeout: 150000 });
  await expect(page.locator('#f-merchant')).toHaveValue('MediaMarkt');
  await expect(page.locator('#f-purchaseDate')).toHaveValue('2026-11-14');
  await expect(page.locator('#f-price')).toHaveValue('278,99');
  await expect(page.locator('#f-product')).toHaveValue(/AIRFRYER/i);
  await expect(page.locator('#f-category')).toHaveValue('Haushaltsgeräte');
  await expect(page.getByText(/Erkannt: Händler, Datum, Betrag, Produkt/)).toBeVisible();
  // Produktnamen verbessern und Herstellergarantie wählen
  await page.locator('#f-product').fill('Philips Airfryer XXL');
  await page.locator('#f-warrantyMonths').selectOption('36');
  await expect(page.locator('#fristPreview')).toContainText('bis 14.11.2028');
  await expect(page.locator('#fristPreview')).toContainText('bis 14.11.2029');
  await page.getByRole('button', { name: 'Beleg speichern' }).click();
  await expect(page).toHaveURL(/#beleg\//);
  await expect(page.locator('h1')).toHaveText('Philips Airfryer XXL');
  await expect(page.locator('#mainPhoto')).toBeVisible();
  await expect(page.locator('.card').filter({ hasText: 'Fristen' })).toContainText('Herstellergarantie');
  // In der Liste erscheint der Beleg mit Vorschaubild
  await page.getByRole('link', { name: 'Tresor', exact: true }).click();
  await expect(page.locator('.item')).toHaveCount(1);
  await expect(page.locator('.item img')).toHaveCount(1);
  await expect(page.locator('.item')).toContainText('278,99 €');
});

test('PDF-Rechnung: Text wird gelesen, Online-Kauf mit Widerrufsfrist', async ({ page }) => {
  await page.goto('./#neu');
  await page.locator('#fileInput').setInputFiles(path.join(fixtures, 'rechnung.pdf'));
  await expect(page.locator('#rform')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('#f-purchaseDate')).toHaveValue('2026-12-03');
  await expect(page.locator('#f-price')).toHaveValue('299,00');
  await expect(page.locator('#f-merchant')).toHaveValue('Beispielshop GmbH');
  await expect(page.getByRole('button', { name: 'Online', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#f-product').fill('Sony WH-1000XM5');
  await page.locator('#f-deliveryDate').fill('2026-12-05');
  await expect(page.locator('#fristPreview')).toContainText('Widerruf');
  await expect(page.locator('#fristPreview')).toContainText('bis 19.12.2026');
  await page.getByRole('button', { name: 'Beleg speichern' }).click();
  await expect(page.locator('.badge.bald').first()).toContainText('noch 2 Tage');
  await expect(page.getByRole('button', { name: /Rechnung \(PDF\) öffnen/ })).toBeVisible();
  // Startseite warnt vor der bald endenden Frist
  await page.getByRole('link', { name: 'Übersicht' }).click();
  await expect(page.getByText('1 Frist endet in den nächsten 30 Tagen')).toBeVisible();
});

test('Eingaben werden geprüft und verständlich gemeldet', async ({ page }) => {
  await page.goto('./#neu');
  await page.getByRole('button', { name: 'Ohne Beleg von Hand eintragen' }).click();
  await expect(page.locator('#f-deliveryDate')).toBeHidden();
  await page.locator('#f-purchaseDate').fill('2027-01-05');
  await page.locator('#f-price').fill('zwölf');
  await page.getByRole('button', { name: 'Beleg speichern' }).click();
  await expect(page.getByText('Bitte gib an, was du gekauft hast.')).toBeVisible();
  await expect(page.getByText('Das Kaufdatum liegt in der Zukunft.')).toBeVisible();
  await expect(page.getByText(/Preis als Zahl/)).toBeVisible();
  await expect(page).toHaveURL(/#neu/);
  await page.locator('#f-product').fill('Toaster');
  await page.locator('#f-purchaseDate').fill('2026-12-10');
  await page.locator('#f-price').fill('39,90');
  await page.getByRole('button', { name: 'Online', exact: true }).click();
  await page.locator('#f-deliveryDate').fill('2026-12-01');
  await page.getByRole('button', { name: 'Beleg speichern' }).click();
  await expect(page.getByText('Das Lieferdatum liegt vor dem Kaufdatum.')).toBeVisible();
  await page.locator('#f-deliveryDate').fill('2026-12-12');
  await page.getByRole('button', { name: 'Beleg speichern' }).click();
  await expect(page).toHaveURL(/#beleg\//);
  await expect(page.locator('dl.facts')).toContainText('39,90 €');
});

test('Suche, Filter und Sortierung im Tresor', async ({ page }) => {
  await addManual(page, { product: 'Fernseher LG OLED', merchant: 'Saturn', date: '2025-06-01', price: '1.299,00', warranty: '60' });
  await addManual(page, { product: 'Akkuschrauber', merchant: 'OBI', date: '2026-12-15', price: '89,00' });
  await addManual(page, { product: 'Alter Mixer', merchant: 'Kaufhaus', date: '2019-01-01', price: '20' });
  await page.goto('./#tresor');
  await expect(page.locator('.item')).toHaveCount(3);
  await expect(page.locator('.item').first()).toContainText('Akkuschrauber');
  await page.locator('#q').fill('saturn');
  await expect(page.locator('.item')).toHaveCount(1);
  await expect(page.locator('.item')).toContainText('Fernseher');
  await page.locator('#q').fill('');
  await page.locator('#sort').selectOption('preis');
  await expect(page.locator('.item').first()).toContainText('Fernseher');
  await page.getByRole('button', { name: 'Abgelaufen' }).click();
  await expect(page.locator('.item')).toHaveCount(1);
  await expect(page.locator('.item')).toContainText('Alter Mixer');
  await page.getByRole('button', { name: 'Mit Garantie' }).click();
  await expect(page.locator('.item')).toHaveCount(2);
  await page.getByRole('button', { name: 'Alle', exact: true }).click();
  await page.locator('#q').fill('gibtsnicht');
  await expect(page.getByText('Keine Belege gefunden.')).toBeVisible();
});

test('Bearbeiten bleibt nach Neuladen erhalten', async ({ page }) => {
  await addManual(page, { product: 'Kaffeemaschine', merchant: 'Tchibo', date: '2026-11-01', price: '199' });
  await page.getByRole('link', { name: /Bearbeiten/ }).click();
  await page.locator('#f-product').fill('Kaffeevollautomat');
  await page.locator('#f-serialNumber').fill('ABC-999');
  await page.locator('#f-returnDays').selectOption('30');
  await page.getByRole('button', { name: 'Beleg speichern' }).click();
  await expect(page.locator('h1')).toHaveText('Kaffeevollautomat');
  await page.reload();
  await expect(page.locator('h1')).toHaveText('Kaffeevollautomat');
  await expect(page.locator('dl.facts')).toContainText('ABC-999');
  await expect(page.locator('.deadline').filter({ hasText: 'Rückgabe beim Händler' })).toContainText('bis 01.12.2026');
  await expect(page.locator('.deadline').filter({ hasText: 'Rückgabe beim Händler' })).toContainText('abgelaufen');
  // Zurück-Knopf führt zum Tresor
  await page.locator('#backBtn').click();
  await expect(page).toHaveURL(/#tresor/);
});

test('Kalenderdatei enthält Fristen mit Erinnerungen', async ({ page }) => {
  await addManual(page, { product: 'Waschmaschine', merchant: 'MediaMarkt', date: '2026-12-10', online: true, delivery: '2026-12-12', warranty: '24' });
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: /In den Kalender eintragen/ }).click();
  const d = await dl;
  expect(d.suggestedFilename()).toBe('fristen-Waschmaschine.ics');
  const ics = await readFile(await d.path(), 'utf8');
  expect(ics).toContain('BEGIN:VCALENDAR');
  expect((ics.match(/BEGIN:VEVENT/g) || []).length).toBe(3);
  expect(ics).toContain('DTSTART;VALUE=DATE:20261226');
  expect(ics).toContain('SUMMARY:Widerruf endet: Waschmaschine');
  expect(ics).toContain('TRIGGER:-P29DT15H');
  expect(ics.replace(/\r\n /g, '')).toContain('Produkt: Waschmaschine\\nHändler: MediaMarkt\\nGekauft am: 10.12.2026');
});

test('Musterbrief: Mängelanzeige als PDF und Text', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await addManual(page, { product: 'Staubsauger Dyson V15', merchant: 'Saturn', date: '2026-02-01', price: '649,00' });
  await page.getByRole('link', { name: /Brief schreiben/ }).click();
  await expect(page.getByText('Gewährleistung läuft bis 01.02.2028')).toBeVisible();
  await page.getByRole('button', { name: /Mängelanzeige/ }).click();
  await expect(page).toHaveURL(/#brief\/.+\/maengel/);
  // Pflichtfelder
  await page.getByRole('button', { name: /Als PDF/ }).click();
  await expect(page.getByText(/Bitte ausfüllen: Was ist kaputt/)).toBeVisible();
  await page.locator('#q-defect').fill('Der Akku hält nur noch 2 Minuten.');
  await page.getByRole('button', { name: /Als PDF/ }).click();
  await expect(page.getByText('Bitte gib deinen Namen als Absender an.')).toBeVisible();
  await page.locator('#p-name').fill('Max Muster');
  await page.locator('#p-street').fill('Hauptstraße 1');
  await page.locator('#p-city').fill('10115 Berlin');
  await page.locator('#r-address').fill('Saturn Filiale\nAlexanderplatz 1\n10178 Berlin');
  await expect(page.locator('#letterPreview')).toContainText('Leider weist die Ware folgenden Mangel auf: Der Akku hält nur noch 2 Minuten.');
  await expect(page.locator('#letterPreview')).toContainText('Berlin, 17.12.2026');
  await expect(page.locator('#letterPreview')).toContainText('bis zum 31.12.2026');
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: /Als PDF/ }).click();
  const d = await dl;
  expect(d.suggestedFilename()).toBe('Mangelanzeige-Staubsauger-Dyson-V15.pdf');
  const pdf = await readFile(await d.path());
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  expect(pdf.length).toBeGreaterThan(2000);
  await page.getByRole('button', { name: /Text kopieren/ }).click();
  await expect(page.getByText('Text kopiert')).toBeVisible();
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(clip).toContain('Mängelanzeige: Staubsauger Dyson V15');
  // Absender wurde gespeichert und ist beim nächsten Brief da
  await page.waitForTimeout(500);
  await page.goto('./#einstellungen');
  await expect(page.locator('#p-name')).toHaveValue('Max Muster');
});

test('Sicherung: exportieren, alles löschen, wiederherstellen', async ({ page }) => {
  await page.goto('./#neu');
  await page.locator('#fileInput').setInputFiles(path.join(fixtures, 'bon.jpg'));
  await page.getByRole('button', { name: 'Überspringen und von Hand eintragen' }).click();
  await expect(page.locator('#rform')).toBeVisible();
  await expect(page.getByText(/Texterkennung übersprungen/)).toBeVisible();
  await page.locator('#f-product').fill('Airfryer');
  await page.getByRole('button', { name: 'Beleg speichern' }).click();
  await expect(page.locator('#mainPhoto')).toBeVisible();
  await addManual(page, { product: 'Zweites Gerät', date: '2026-10-10' });

  await page.goto('./#einstellungen');
  await expect(page.getByText(/2 Belege, 1 Dokument/)).toBeVisible();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: /Sicherung erstellen/ }).click();
  const d = await dl;
  const backupPath = await d.path();
  const backup = JSON.parse(await readFile(backupPath, 'utf8'));
  expect(backup.receipts).toHaveLength(2);
  expect(backup.files[0].data).toMatch(/^data:image\/jpeg;base64,/);

  await page.getByRole('button', { name: 'Alle Daten löschen' }).click();
  await page.getByRole('button', { name: 'Alles löschen' }).click();
  await expect(page).toHaveURL(/#home/);
  await expect(page.getByText('Nie wieder einen Garantiefall verlieren.')).toBeVisible();

  await page.goto('./#einstellungen');
  await page.locator('#importInput').setInputFiles({ name: 'sicherung.json', mimeType: 'application/json', buffer: await readFile(backupPath) });
  await page.getByRole('button', { name: 'Wiederherstellen', exact: true }).click();
  await expect(page.getByText('2 Belege wiederhergestellt')).toBeVisible();
  await page.goto('./#tresor');
  await expect(page.locator('.item')).toHaveCount(2);
  await page.locator('.item', { hasText: 'Airfryer' }).click();
  await expect(page.locator('#mainPhoto')).toBeVisible();
  const ok = await page.locator('#mainPhoto').evaluate(img => img.complete && img.naturalWidth > 0);
  expect(ok).toBe(true);

  // Kaputte Datei wird freundlich abgelehnt
  await page.goto('./#einstellungen');
  await page.locator('#importInput').setInputFiles({ name: 'kaputt.json', mimeType: 'application/json', buffer: Buffer.from('{nicht json') });
  await expect(page.getByText('Die Datei ist keine gültige Sicherung.')).toBeVisible();
});

test('Dokumente anhängen, ansehen, entfernen und Beleg löschen', async ({ page }) => {
  await addManual(page, { product: 'Bohrmaschine', date: '2026-09-09' });
  await page.locator('#attKind').selectOption('anleitung');
  await page.locator('#attInput').setInputFiles(path.join(fixtures, 'rechnung.pdf'));
  await expect(page.getByText('Dokument angehängt')).toBeVisible();
  await expect(page.locator('.file')).toContainText('Bedienungsanleitung: rechnung.pdf');
  await page.locator('#attKind').selectOption('beleg');
  await page.locator('#attInput').setInputFiles(path.join(fixtures, 'bon.jpg'));
  await expect(page.locator('#mainPhoto')).toBeVisible();
  await page.locator('#mainPhoto').click();
  await expect(page.locator('.viewer img')).toBeVisible();
  await page.getByRole('button', { name: 'Schließen' }).click();
  await expect(page.locator('.viewer')).toHaveCount(0);
  await page.getByRole('button', { name: 'rechnung.pdf entfernen' }).click();
  await page.locator('#dialogOk').click();
  await expect(page.locator('.file')).toHaveCount(1);
  await page.getByRole('button', { name: 'Löschen', exact: true }).click();
  await page.locator('#dialogOk').click();
  await expect(page).toHaveURL(/#tresor/);
  await expect(page.getByText('Dein Tresor ist noch leer')).toBeVisible();
});

test('Eingaben werden nie als HTML ausgeführt', async ({ page }) => {
  const evil = '<img src=x onerror="window.__hacked=1">';
  await addManual(page, { product: evil, merchant: '<b>Fett</b>' });
  await expect(page.locator('h1')).toHaveText(evil);
  await page.goto('./#tresor');
  await expect(page.locator('.item')).toContainText(evil);
  await page.goto('./#home');
  expect(await page.evaluate(() => window.__hacked)).toBeUndefined();
});

test('Unbekannte Adresse und gelöschter Beleg führen nicht ins Leere', async ({ page }) => {
  await page.goto('./#beleg/gibt-es-nicht');
  await expect(page.getByText('Beleg nicht gefunden')).toBeVisible();
  await page.goto('./#quatsch');
  await expect(page.locator('.hero')).toBeVisible();
});

test('App funktioniert offline, nachdem sie einmal geladen wurde', async ({ page, context }) => {
  await page.goto('./');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await addManual(page, { product: 'Offline-Test', date: '2026-12-01' });
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('h1')).toHaveText('Offline-Test');
  await page.goto('./#tresor');
  await expect(page.locator('.item')).toHaveCount(1);
  await context.setOffline(false);
});
