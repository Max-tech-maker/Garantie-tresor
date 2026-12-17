import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, addMonths, diffDays, isValidISO, formatDE, formatLongDE, todayISO } from '../../js/dates.js';

test('isValidISO erkennt gültige und ungültige Daten', () => {
  assert.equal(isValidISO('2026-02-28'), true);
  assert.equal(isValidISO('2024-02-29'), true);
  assert.equal(isValidISO('2026-02-29'), false);
  assert.equal(isValidISO('2026-13-01'), false);
  assert.equal(isValidISO('2026-04-31'), false);
  assert.equal(isValidISO('2026-4-1'), false);
  assert.equal(isValidISO(''), false);
  assert.equal(isValidISO(null), false);
});

test('addDays über Monats- und Jahresgrenzen', () => {
  assert.equal(addDays('2026-12-20', 14), '2027-01-03');
  assert.equal(addDays('2024-02-20', 14), '2024-03-05');
  assert.equal(addDays('2026-03-25', 14), '2026-04-08'); // Zeitumstellung egal
  assert.equal(addDays('2026-10-20', 14), '2026-11-03');
  assert.equal(addDays('2026-01-01', 365), '2027-01-01');
});

test('addMonths klemmt auf Monatsende (§ 188 Abs. 3 BGB)', () => {
  assert.equal(addMonths('2025-03-12', 24), '2027-03-12');
  assert.equal(addMonths('2024-02-29', 24), '2026-02-28');
  assert.equal(addMonths('2024-02-29', 48), '2028-02-29');
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2026-08-31', 1), '2026-09-30');
  assert.equal(addMonths('2026-11-15', 2), '2027-01-15');
  assert.equal(addMonths('2026-12-31', 12), '2027-12-31');
  assert.equal(addMonths('2026-05-10', 60), '2031-05-10');
});

test('diffDays', () => {
  assert.equal(diffDays('2026-12-17', '2026-12-17'), 0);
  assert.equal(diffDays('2026-12-17', '2027-01-16'), 30);
  assert.equal(diffDays('2026-12-17', '2026-12-10'), -7);
});

test('Formatierung', () => {
  assert.equal(formatDE('2027-03-05'), '05.03.2027');
  assert.equal(formatLongDE('2027-03-05'), '5. März 2027');
  assert.equal(formatDE('quatsch'), '');
});

test('todayISO nutzt lokales Datum', () => {
  assert.equal(todayISO(new Date(2026, 11, 17, 23, 59)), '2026-12-17');
  assert.equal(todayISO(new Date(2026, 0, 1, 0, 1)), '2026-01-01');
});
