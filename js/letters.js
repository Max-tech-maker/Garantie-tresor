// Musterbriefe: feste Textbausteine mit Platzhaltern (wie ein Formularbuch).
// Die App bewertet keinen Einzelfall, sie füllt nur Vorlagen aus.
import { addDays, formatDE, todayISO } from './dates.js';
import { formatEuro } from './parser.js';

export const LETTER_TYPES = {
  widerruf: {
    title: 'Widerruf (Online-Kauf zurückgeben)',
    short: 'Widerruf',
    intro: 'Für Online-Käufe: Du gibst die Ware innerhalb der Widerrufsfrist ohne Angabe von Gründen zurück. Die Vorlage folgt dem gesetzlichen Muster-Widerrufsformular.',
    recipientHint: 'An den Händler (Online-Shop)',
    questions: [
      { id: 'orderNumber', label: 'Bestellnummer (falls vorhanden)', type: 'text' },
      { id: 'orderDate', label: 'Bestellt am', type: 'date', from: 'purchaseDate' },
      { id: 'receivedDate', label: 'Erhalten am', type: 'date', from: 'deliveryDate' },
    ],
  },
  maengel: {
    title: 'Mängelanzeige (Gewährleistung beim Händler)',
    short: 'Mängelanzeige',
    intro: 'Wenn ein Produkt einen Mangel hat: Du forderst den Händler auf, es zu reparieren oder zu ersetzen (Nacherfüllung).',
    recipientHint: 'An den Händler, bei dem du gekauft hast',
    questions: [
      { id: 'defect', label: 'Was ist kaputt oder funktioniert nicht?', type: 'textarea', required: true, placeholder: 'z. B. Das Gerät schaltet sich nach wenigen Minuten von selbst aus.' },
      { id: 'since', label: 'Seit wann tritt der Mangel auf?', type: 'date' },
      { id: 'wish', label: 'Was möchtest du?', type: 'select', options: ['Reparatur', 'Ersatzlieferung', 'Reparatur oder Ersatzlieferung (Wahl des Händlers)'] },
      { id: 'deadlineDays', label: 'Frist für den Händler (Tage)', type: 'number', value: 14 },
    ],
  },
  garantie: {
    title: 'Garantiefall (beim Hersteller)',
    short: 'Garantiefall',
    intro: 'Wenn die Herstellergarantie noch läuft: Du meldest den Defekt beim Hersteller. Die Bedingungen stehen in der Garantiekarte.',
    recipientHint: 'An den Hersteller (Adresse oft in der Garantiekarte)',
    questions: [
      { id: 'defect', label: 'Was ist kaputt oder funktioniert nicht?', type: 'textarea', required: true, placeholder: 'z. B. Der Akku lädt nicht mehr.' },
      { id: 'since', label: 'Seit wann tritt der Defekt auf?', type: 'date' },
      { id: 'serial', label: 'Seriennummer', type: 'text', from: 'serialNumber' },
    ],
  },
};

function line(v) { return (v ?? '').toString().trim(); }

function addressBlock(lines) {
  return lines.map(line).filter(Boolean).join('\n');
}

/**
 * Erzeugt Betreff und Text eines Briefes.
 * type: 'widerruf' | 'maengel' | 'garantie'
 * receipt: Beleg; answers: Antworten auf die Fragen; profile: { name, street, city, email, phone }
 * recipient: { name, address, email }
 */
export function buildLetter(type, receipt, answers = {}, profile = {}, recipient = {}, today = todayISO()) {
  if (!LETTER_TYPES[type]) throw new Error('Unbekannter Brieftyp: ' + type);
  const product = line(receipt.product) || 'das Produkt';
  const price = receipt.price ? ` zum Preis von ${formatEuro(receipt.price)}` : '';
  const bought = receipt.purchaseDate ? formatDE(receipt.purchaseDate) : '';
  const senderName = line(profile.name) || '[Dein Name]';
  const sender = addressBlock([profile.name || '[Dein Name]', profile.street || '[Straße und Hausnummer]', profile.city || '[PLZ und Ort]', profile.email]);
  const to = addressBlock([recipient.name || receipt.merchant || '[Empfänger]', recipient.address]);
  const place = line(profile.city).replace(/^\d{4,5}\s*/, '');
  const dateLine = `${place ? place + ', ' : ''}${formatDE(today)}`;

  let subject, body;
  if (type === 'widerruf') {
    const order = line(answers.orderNumber);
    subject = `Widerruf meines Kaufvertrags${order ? `, Bestellnummer ${order}` : ''}`;
    const od = answers.orderDate ? formatDE(answers.orderDate) : bought;
    const rd = answers.receivedDate ? formatDE(answers.receivedDate) : '';
    body = [
      'Sehr geehrte Damen und Herren,',
      '',
      `hiermit widerrufe ich den von mir abgeschlossenen Vertrag über den Kauf der folgenden Ware: ${product}.`,
      '',
      od ? `Bestellt am: ${od}` : null,
      rd ? `Erhalten am: ${rd}` : null,
      order ? `Bestellnummer: ${order}` : null,
      '',
      'Bitte erstatten Sie mir den Kaufpreis einschließlich der Hinsendekosten und teilen Sie mir mit, wie ich die Ware zurücksenden soll.',
      '',
      'Bitte bestätigen Sie mir den Eingang dieses Widerrufs.',
    ];
  } else if (type === 'maengel') {
    const defect = line(answers.defect) || '[Beschreibung des Mangels]';
    const since = answers.since ? ` Der Mangel ist seit dem ${formatDE(answers.since)} aufgetreten.` : '';
    const wish = line(answers.wish) || 'Reparatur oder Ersatzlieferung (Wahl des Händlers)';
    const days = Math.max(1, parseInt(answers.deadlineDays, 10) || 14);
    let wishText;
    if (wish === 'Reparatur') wishText = 'die Reparatur der Ware';
    else if (wish === 'Ersatzlieferung') wishText = 'die Lieferung einer mangelfreien Ersatzware';
    else wishText = 'die Beseitigung des Mangels durch Reparatur oder Lieferung einer mangelfreien Ersatzware';
    subject = `Mängelanzeige: ${product}${bought ? `, gekauft am ${bought}` : ''}`;
    body = [
      'Sehr geehrte Damen und Herren,',
      '',
      `am ${bought || '[Kaufdatum]'} habe ich bei Ihnen ${product}${price} gekauft.`,
      '',
      `Leider weist die Ware folgenden Mangel auf: ${defect}${since}`,
      '',
      `Ich fordere Sie hiermit auf, den Mangel im Rahmen der gesetzlichen Gewährleistung zu beheben, und bitte um ${wishText}.`,
      '',
      `Bitte teilen Sie mir bis zum ${formatDE(addDays(today, days))} mit, wie wir weiter vorgehen.`,
      '',
      'Eine Kopie des Kaufbelegs liegt bei.',
    ];
  } else {
    const defect = line(answers.defect) || '[Beschreibung des Defekts]';
    const since = answers.since ? ` Der Defekt ist seit dem ${formatDE(answers.since)} aufgetreten.` : '';
    const serial = line(answers.serial);
    subject = `Garantiefall: ${product}${serial ? `, Seriennummer ${serial}` : ''}`;
    body = [
      'Sehr geehrte Damen und Herren,',
      '',
      `am ${bought || '[Kaufdatum]'} habe ich ${product}${receipt.merchant ? ` bei ${receipt.merchant}` : ''}${price} gekauft.${serial ? ` Die Seriennummer lautet ${serial}.` : ''}`,
      '',
      `Das Gerät hat folgenden Defekt: ${defect}${since}`,
      '',
      'Ich möchte hiermit Ansprüche aus Ihrer Herstellergarantie geltend machen. Bitte teilen Sie mir mit, wie ich das Gerät einsenden oder abgeben kann.',
      '',
      'Eine Kopie des Kaufbelegs liegt bei.',
    ];
  }
  body.push('', 'Mit freundlichen Grüßen', '', senderName);
  const text = body.filter(x => x !== null).join('\n').replace(/\n{3,}/g, '\n\n');
  return { subject, sender, to, dateLine, body: text, full: `${sender}\n\n${to}\n\n${dateLine}\n\n${subject}\n\n${text}\n` };
}

/**
 * Hilfe beim Auswählen der Vorlage. Zeigt nur Fristen an, bewertet nichts.
 * Gibt eine Liste { type, available, note } zurück.
 */
export function suggestLetters(receipt, deadlines, statusFn) {
  const by = Object.fromEntries(deadlines.map(d => [d.type, d]));
  const res = [];
  const entry = (type, d, missing) => {
    if (!d) return { type, note: missing, open: false, state: 'none' };
    const st = statusFn(d.end);
    const open = st.days >= 0;
    return {
      type, open, state: st.state,
      note: open ? `${d.label} läuft bis ${formatDE(d.end)} (${st.text}).` : `${d.label} lief bis ${formatDE(d.end)}.`,
    };
  };
  res.push(entry('widerruf', by.widerruf, 'Nur bei Online-Käufen vorgesehen. Du kannst die Vorlage trotzdem nutzen.'));
  res.push(entry('maengel', by.gewaehrleistung, 'Für diesen Beleg ist keine Gewährleistung eingetragen.'));
  res.push(entry('garantie', by.garantie, 'Für diesen Beleg ist keine Herstellergarantie eingetragen.'));
  return res;
}
