import * as db from './db.js';
import { computeDeadlines, deadlineStatus, upcomingDeadlines, nextDeadline, LEGAL_WARRANTY_OPTIONS, DEADLINE_TYPES } from './deadlines.js';
import { parseReceiptText, parseAmount, formatEuro, CATEGORIES } from './parser.js';
import { todayISO, formatDE, isValidISO, diffDays } from './dates.js';
import { buildICS, deadlineEvents } from './ics.js';
import { validateReceipt } from './validate.js';
import { LETTER_TYPES, buildLetter, suggestLetters } from './letters.js';

export const APP_VERSION = '1.0.0';

const view = document.getElementById('view');
const titleEl = document.getElementById('title');
const backBtn = document.getElementById('backBtn');

const state = {
  receipts: [],
  profile: {},
  draft: null, // neuer Beleg während der Erfassung
  list: { q: '', status: 'alle', cat: '', sort: 'neu' },
  urls: [], // Objekt-URLs, die beim Seitenwechsel freigegeben werden
  renderToken: 0,
};

// ---------- Hilfen ----------

const $ = (sel, root = view) => root.querySelector(sel);
const $$ = (sel, root = view) => Array.from(root.querySelectorAll(sel));

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function objectURL(blob) {
  const u = URL.createObjectURL(blob);
  state.urls.push(u);
  return u;
}

function releaseURLs() {
  for (const u of state.urls) URL.revokeObjectURL(u);
  state.urls = [];
}

let toastTimer = null;
function toast(msg, isError = false) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.toggle('err', !!isError);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), isError ? 5000 : 2600);
}

function confirmDialog(title, text, okLabel = 'Löschen') {
  const dlg = document.getElementById('dialog');
  document.getElementById('dialogTitle').textContent = title;
  document.getElementById('dialogText').textContent = text;
  document.getElementById('dialogOk').textContent = okLabel;
  return new Promise(resolve => {
    if (typeof dlg.showModal !== 'function') { resolve(window.confirm(`${title}\n\n${text}`)); return; }
    dlg.returnValue = '';
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
    dlg.showModal();
  });
}

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches;

/** Datei teilen (iPhone: Teilen-Menü) oder herunterladen. */
async function deliverFile(blob, filename, { share = true, title = filename } = {}) {
  const file = new File([blob], filename, { type: blob.type });
  if (share && navigator.canShare && navigator.share) {
    try {
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title });
        return 'shared';
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return 'aborted';
      // sonst: auf Download ausweichen
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return 'downloaded';
}

function safeName(s) {
  return String(s || 'beleg').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'beleg';
}

function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

async function makeThumb(blob) {
  try {
    const { shrinkImage } = await import('./ocr.js');
    return await blobToDataURL(await shrinkImage(blob, 240, 0.7));
  } catch { return null; }
}

const ICONS = {
  receipt: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>',
  camera: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  file: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/></svg>',
  pen: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  cal: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>',
  mail: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
  share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 12v8h14v-8"/></svg>',
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/></svg>',
  vault: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="12" cy="12" r="3.5"/><path d="M12 8.5V7M15.5 12H17M12 15.5V17M8.5 12H7"/></svg>',
};

function statusBadge(item) {
  if (!item) return '<span class="badge none">keine Frist offen</span>';
  return `<span class="badge ${item.status.state}">${esc(item.deadline.label)}: ${esc(item.status.text)}</span>`;
}

function setTitle(t, showBack) {
  titleEl.textContent = t;
  document.title = t === 'Garantie-Tresor' ? t : `${t} · Garantie-Tresor`;
  backBtn.hidden = !showBack;
}

function setTab(tab) {
  for (const a of document.querySelectorAll('.tabs a')) {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

async function reloadReceipts() {
  state.receipts = await db.getAllReceipts();
}

// ---------- Router ----------

const routes = {
  home: renderHome,
  tresor: renderList,
  neu: renderAdd,
  beleg: renderDetail,
  bearbeiten: renderEdit,
  brief: renderLetter,
  einstellungen: renderSettings,
};

async function router() {
  const hash = decodeURIComponent(location.hash.replace(/^#/, '')) || 'home';
  const [name, ...params] = hash.split('/');
  const fn = routes[name] || renderHome;
  const token = ++state.renderToken;
  releaseURLs();
  document.querySelector('.viewer')?.remove();
  try {
    await fn(token, ...params);
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="card"><h2>Da ist etwas schiefgelaufen</h2><p>${esc(e.message || e)}</p><a class="btn" href="#home">Zur Übersicht</a></div>`;
  }
  if (token === state.renderToken) {
    window.scrollTo(0, 0);
  }
}

function go(hash, replace = false) {
  if (replace) { history.replaceState(null, '', '#' + hash); router(); }
  else if (location.hash === '#' + hash) router();
  else location.hash = hash;
}

// Zurück: immer zur logisch übergeordneten Seite
export function parentRoute(hash) {
  const [name, id, type] = hash.split('/');
  if ((name === 'bearbeiten' || name === 'brief') && id) return name === 'brief' && type ? `brief/${id}` : `beleg/${id}`;
  return 'tresor';
}
backBtn.addEventListener('click', () => {
  go(parentRoute(decodeURIComponent(location.hash.replace(/^#/, ''))));
});

// ---------- Übersicht ----------

async function renderHome(token) {
  setTitle('Garantie-Tresor', false);
  setTab('home');
  await reloadReceipts();
  const today = todayISO();
  const upcoming = upcomingDeadlines(state.receipts, today);
  const soon = upcoming.filter(x => x.status.days <= 30);
  const covered = state.receipts.filter(r => computeDeadlines(r).some(d => (d.type === 'gewaehrleistung' || d.type === 'garantie') && d.end >= today)).length;

  let banners = '';
  const dismissed = await db.getSetting('installHintDismissed', false);
  if (isIOS() && !isStandalone() && !dismissed) {
    banners += `<div class="banner info" id="installHint"><div><b>Tipp: Als App auf den Home-Bildschirm</b>Tippe in Safari unten auf <b style="display:inline">Teilen</b> und dann auf <b style="display:inline">„Zum Home-Bildschirm“</b>. So bleiben deine Belege dauerhaft gespeichert.</div><button class="x" aria-label="Hinweis schließen" data-act="dismiss">×</button></div>`;
  }

  if (!state.receipts.length) {
    view.innerHTML = `${banners}
      <div class="hero">
        <h2>Nie wieder einen Garantiefall verlieren.</h2>
        <p>Fotografiere deinen Kassenbon. Die App erkennt Datum und Betrag, berechnet Rückgabe- und Garantiefristen und hilft dir im Ernstfall mit einem fertigen Brief.</p>
        <a class="btn block" href="#neu">${ICONS.camera} Ersten Beleg erfassen</a>
      </div>
      <div class="card stack">
        <h2>So funktioniert's</h2>
        <p><b>1. Beleg erfassen.</b> Foto vom Bon oder PDF-Rechnung auswählen.</p>
        <p><b>2. Prüfen.</b> Du bestätigst Produkt, Datum und Preis.</p>
        <p><b>3. Fristen im Blick.</b> Widerruf, Rückgabe, Gewährleistung und Garantie, auf Wunsch im iPhone-Kalender mit Erinnerung.</p>
        <p><b>4. Im Garantiefall.</b> Ein Musterbrief, fertig als PDF oder E-Mail.</p>
        <p class="muted small">Deine Belege bleiben nur auf diesem Gerät. Nichts wird hochgeladen.</p>
      </div>`;
  } else {
    const items = upcoming.slice(0, 8).map(x => `
      <a class="item" href="#beleg/${encodeURIComponent(x.receipt.id)}">
        <div class="thumb">${x.receipt.thumb ? `<img alt="" src="${esc(x.receipt.thumb)}">` : ICONS.receipt}</div>
        <div><div class="t">${esc(x.receipt.product || 'Ohne Namen')}</div><div class="s">${esc(x.deadline.label)} bis ${esc(formatDE(x.deadline.end))}</div></div>
        <div class="r"><span class="badge ${x.status.state}">${esc(x.status.text)}</span></div>
      </a>`).join('');
    view.innerHTML = `${banners}
      <div class="hero">
        <div class="stats">
          <div><b>${state.receipts.length}</b><span>${state.receipts.length === 1 ? 'Beleg' : 'Belege'}</span></div>
          <div><b>${covered}</b><span>mit Garantie</span></div>
          <div><b>${soon.length}</b><span>bald fällig</span></div>
        </div>
        <a class="btn block" href="#neu">${ICONS.camera} Beleg hinzufügen</a>
      </div>
      ${soon.length ? `<div class="banner"><div><b>${soon.length === 1 ? '1 Frist endet' : `${soon.length} Fristen enden`} in den nächsten 30 Tagen</b>Schau sie dir an, bevor es zu spät ist.</div></div>` : ''}
      <h2>Nächste Fristen</h2>
      ${items ? `<div class="list">${items}</div>` : '<p class="muted">Keine offenen Fristen. Alles erledigt.</p>'}
      ${upcoming.length ? `<p style="margin-top:16px"><button class="btn ghost block" data-act="cal-all">${ICONS.cal} Alle Fristen in den Kalender</button></p>` : ''}`;
  }

  $('[data-act="dismiss"]')?.addEventListener('click', async () => {
    await db.setSetting('installHintDismissed', true);
    $('#installHint')?.remove();
  });
  $('[data-act="cal-all"]')?.addEventListener('click', () => exportCalendar(state.receipts));
}

async function exportCalendar(receipts, name = 'garantie-fristen') {
  const today = todayISO();
  const events = [];
  for (const r of receipts) {
    const open = computeDeadlines(r).filter(d => d.end >= today);
    events.push(...deadlineEvents(r, open));
  }
  if (!events.length) { toast('Es gibt keine offenen Fristen.'); return; }
  const ics = buildICS(events);
  const res = await deliverFile(new Blob([ics], { type: 'text/calendar' }), `${name}.ics`, { share: false });
  if (res !== 'aborted') toast(`${events.length} ${events.length === 1 ? 'Frist' : 'Fristen'} als Kalenderdatei erstellt. Öffne sie und tippe auf „Hinzufügen“.`);
}

// ---------- Tresor (Liste) ----------

function receiptMatches(r, q) {
  if (!q) return true;
  const hay = [r.product, r.merchant, r.category, r.notes, r.serialNumber, r.ocrText, r.price ? formatEuro(r.price) : '', formatDE(r.purchaseDate)]
    .join(' ').toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every(w => hay.includes(w));
}

async function renderList(token) {
  setTitle('Tresor', false);
  setTab('tresor');
  await reloadReceipts();
  const s = state.list;
  const cats = Array.from(new Set(state.receipts.map(r => r.category).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'de'));
  view.innerHTML = `
    <label class="field" style="margin-bottom:10px"><span class="sr" style="position:absolute;left:-9999px">Suchen</span>
      <input type="search" id="q" placeholder="Suchen: Produkt, Händler, Seriennummer …" value="${esc(s.q)}" autocomplete="off" enterkeyhint="search"></label>
    <div class="chips" role="group" aria-label="Filter">
      ${[['alle', 'Alle'], ['laeuft', 'Mit Garantie'], ['bald', 'Bald fällig'], ['abgelaufen', 'Abgelaufen']].map(([k, l]) => `<button class="chip" data-status="${k}" aria-pressed="${s.status === k}">${l}</button>`).join('')}
    </div>
    <div class="grid2" style="margin-bottom:12px">
      <select id="cat" aria-label="Kategorie"><option value="">Alle Kategorien</option>${cats.map(c => `<option ${c === s.cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
      <select id="sort" aria-label="Sortierung">
        <option value="neu" ${s.sort === 'neu' ? 'selected' : ''}>Neueste Käufe zuerst</option>
        <option value="frist" ${s.sort === 'frist' ? 'selected' : ''}>Nächste Frist zuerst</option>
        <option value="preis" ${s.sort === 'preis' ? 'selected' : ''}>Teuerste zuerst</option>
        <option value="name" ${s.sort === 'name' ? 'selected' : ''}>Name A–Z</option>
      </select>
    </div>
    <div id="results"></div>`;

  const draw = () => {
    const today = todayISO();
    let rows = state.receipts.filter(r => receiptMatches(r, s.q) && (!s.cat || r.category === s.cat)).map(r => ({ r, next: nextDeadline(r, today) }));
    if (s.status === 'laeuft') rows = rows.filter(x => computeDeadlines(x.r).some(d => (d.type === 'gewaehrleistung' || d.type === 'garantie') && d.end >= today));
    if (s.status === 'bald') rows = rows.filter(x => x.next && x.next.status.days <= 30);
    if (s.status === 'abgelaufen') rows = rows.filter(x => !x.next && computeDeadlines(x.r).length);
    const cmpDate = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    if (s.sort === 'neu') rows.sort((a, b) => cmpDate(b.r.purchaseDate || '', a.r.purchaseDate || '') || cmpDate(b.r.createdAt || '', a.r.createdAt || ''));
    if (s.sort === 'frist') rows.sort((a, b) => (a.next ? a.next.status.days : 1e9) - (b.next ? b.next.status.days : 1e9));
    if (s.sort === 'preis') rows.sort((a, b) => (b.r.price || 0) - (a.r.price || 0));
    if (s.sort === 'name') rows.sort((a, b) => (a.r.product || '').localeCompare(b.r.product || '', 'de'));
    const res = $('#results');
    if (!state.receipts.length) {
      res.innerHTML = `<div class="empty">${ICONS.vault}<h2>Dein Tresor ist noch leer</h2><p>Erfasse deinen ersten Beleg, zum Beispiel vom letzten Elektronikkauf.</p><a class="btn" href="#neu">Beleg hinzufügen</a></div>`;
      return;
    }
    if (!rows.length) { res.innerHTML = '<p class="empty">Keine Belege gefunden.</p>'; return; }
    res.innerHTML = `<p class="muted small">${rows.length} ${rows.length === 1 ? 'Beleg' : 'Belege'}</p><div class="list">${rows.map(({ r, next }) => `
      <a class="item" href="#beleg/${encodeURIComponent(r.id)}">
        <div class="thumb">${r.thumb ? `<img alt="" src="${esc(r.thumb)}">` : ICONS.receipt}</div>
        <div><div class="t">${esc(r.product || 'Ohne Namen')}</div><div class="s">${esc([r.merchant, formatDE(r.purchaseDate)].filter(Boolean).join(' · '))}</div></div>
        <div class="r">${next ? `<span class="badge ${next.status.state}">${esc(next.status.text)}</span>` : '<span class="badge none">abgelaufen</span>'}${r.price ? `<span class="p">${esc(formatEuro(r.price))}</span>` : ''}</div>
      </a>`).join('')}</div>`;
  };
  draw();
  $('#q').addEventListener('input', e => { s.q = e.target.value; draw(); });
  $('#cat').addEventListener('change', e => { s.cat = e.target.value; draw(); });
  $('#sort').addEventListener('change', e => { s.sort = e.target.value; draw(); });
  for (const b of $$('[data-status]')) b.addEventListener('click', () => {
    s.status = b.dataset.status;
    for (const x of $$('[data-status]')) x.setAttribute('aria-pressed', String(x === b));
    draw();
  });
}

// ---------- Beleg-Formular (neu + bearbeiten) ----------

function emptyReceipt() {
  return {
    product: '', merchant: '', category: '', purchaseDate: todayISO(), price: null,
    channel: 'laden', deliveryDate: '', returnDays: '', legalWarrantyMonths: 24, warrantyMonths: '',
    serialNumber: '', notes: '',
  };
}

function receiptFormHTML(r) {
  const priceText = r.price ? (r.price / 100).toFixed(2).replace('.', ',') : '';
  const gm = r.warrantyMonths ? String(r.warrantyMonths) : '';
  const gmPresets = ['', '12', '24', '36', '60'];
  const customG = gm && !gmPresets.includes(gm);
  return `
  <form id="rform" novalidate>
    <label class="field"><span>Produkt *</span><input id="f-product" name="product" value="${esc(r.product)}" placeholder="z. B. Waschmaschine Bosch Serie 6" autocomplete="off" required maxlength="120"></label>
    <div class="grid2">
      <label class="field"><span>Händler</span><input id="f-merchant" name="merchant" value="${esc(r.merchant)}" placeholder="z. B. MediaMarkt" autocomplete="off" maxlength="80"></label>
      <label class="field"><span>Kategorie</span><select id="f-category" name="category"><option value="">Bitte wählen</option>${CATEGORIES.map(c => `<option ${c === r.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
    </div>
    <div class="grid2">
      <label class="field"><span>Kaufdatum *</span><input id="f-purchaseDate" type="date" name="purchaseDate" value="${esc(r.purchaseDate || '')}" max="${todayISO()}" required></label>
      <label class="field"><span>Preis in €</span><input id="f-price" name="price" inputmode="decimal" value="${esc(priceText)}" placeholder="0,00" autocomplete="off"></label>
    </div>
    <div class="field" style="margin-bottom:14px"><span style="display:block;font-size:14px;font-weight:600;margin-bottom:6px">Wo gekauft?</span>
      <div class="seg" role="group" aria-label="Wo gekauft">
        <button type="button" data-channel="laden" aria-pressed="${r.channel !== 'online'}">Im Laden</button>
        <button type="button" data-channel="online" aria-pressed="${r.channel === 'online'}">Online</button>
      </div>
    </div>
    <label class="field" id="deliveryWrap" ${r.channel === 'online' ? '' : 'hidden'}><span>Lieferdatum (Ware erhalten am)</span><input id="f-deliveryDate" type="date" name="deliveryDate" value="${esc(r.deliveryDate || '')}"><small>Die Widerrufsfrist beginnt mit dem Erhalt der Ware.</small></label>
    <div class="grid2">
      <label class="field"><span>Rückgabefrist des Händlers</span><select id="f-returnDays" name="returnDays">
        ${[['', 'Keine / weiß nicht'], ['14', '14 Tage'], ['30', '30 Tage'], ['60', '60 Tage'], ['90', '90 Tage'], ['100', '100 Tage'], ['365', '365 Tage']].map(([v, l]) => `<option value="${v}" ${String(r.returnDays || '') === v ? 'selected' : ''}>${l}</option>`).join('')}
        ${r.returnDays && !['14', '30', '60', '90', '100', '365'].includes(String(r.returnDays)) ? `<option value="${esc(r.returnDays)}" selected>${esc(r.returnDays)} Tage</option>` : ''}
      </select><small>Freiwilliges Umtauschrecht, z. B. bei IKEA 365 Tage.</small></label>
      <label class="field"><span>Herstellergarantie</span><select id="f-warrantyMonths" name="warrantyMonths">
        ${[['', 'Keine'], ['12', '1 Jahr'], ['24', '2 Jahre'], ['36', '3 Jahre'], ['60', '5 Jahre']].map(([v, l]) => `<option value="${v}" ${gm === v ? 'selected' : ''}>${l}</option>`).join('')}
        ${customG ? `<option value="${esc(gm)}" selected>${esc(gm)} Monate</option>` : ''}
      </select><small>Steht auf der Garantiekarte oder dem GARAN-Label.</small></label>
    </div>
    <label class="field"><span>Gesetzliche Gewährleistung</span><select id="f-legalWarrantyMonths" name="legalWarrantyMonths">
      ${LEGAL_WARRANTY_OPTIONS.map(o => `<option value="${o.value}" ${Number(r.legalWarrantyMonths ?? 24) === o.value ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
    </select></label>
    <label class="field"><span>Seriennummer</span><input id="f-serialNumber" name="serialNumber" value="${esc(r.serialNumber)}" autocomplete="off" autocapitalize="characters" maxlength="80"></label>
    <label class="field"><span>Notizen</span><textarea id="f-notes" name="notes" maxlength="2000" placeholder="z. B. Kundennummer, Zubehör, Ort der Garantiekarte">${esc(r.notes)}</textarea></label>
    <div class="card" id="fristPreview"></div>
    <p class="error" id="formError" role="alert" hidden></p>
    <button class="btn block" type="submit" id="saveBtn">Beleg speichern</button>
  </form>`;
}

function readForm(form) {
  const v = id => form.querySelector('#f-' + id).value.trim();
  const channel = form.querySelector('[data-channel][aria-pressed="true"]')?.dataset.channel || 'laden';
  return {
    product: v('product'),
    merchant: v('merchant'),
    category: v('category'),
    purchaseDate: v('purchaseDate'),
    priceRaw: v('price'),
    price: v('price') ? parseAmount(v('price')) : null,
    channel,
    deliveryDate: channel === 'online' ? v('deliveryDate') : '',
    returnDays: v('returnDays') ? parseInt(v('returnDays'), 10) : '',
    legalWarrantyMonths: parseInt(v('legalWarrantyMonths'), 10),
    warrantyMonths: v('warrantyMonths') ? parseInt(v('warrantyMonths'), 10) : '',
    serialNumber: v('serialNumber'),
    notes: form.querySelector('#f-notes').value.trim(),
  };
}

function fristPreviewHTML(d) {
  const today = todayISO();
  if (!isValidISO(d.purchaseDate) || d.purchaseDate > today) return '<h2>Deine Fristen</h2><p class="muted small">Sobald das Kaufdatum stimmt, siehst du hier deine Fristen.</p>';
  const list = computeDeadlines(d);
  if (!list.length) return '<h2>Deine Fristen</h2><p class="muted small">Für diese Angaben gibt es keine Fristen.</p>';
  return `<h2>Deine Fristen</h2><p class="muted small">So berechnet die App deine Fristen. Bitte prüfe sie kurz.</p>${list.map(x => deadlineHTML(x, today)).join('')}`;
}

function deadlineHTML(x, today = todayISO()) {
  const st = deadlineStatus(x.end, today);
  const total = Math.max(1, diffDays(x.start, x.end));
  const left = Math.min(100, Math.max(0, Math.round((st.days / total) * 100)));
  return `<div class="deadline">
    <div class="n">${esc(x.label)}</div><div><span class="badge ${st.state}">${esc(st.text)}</span></div>
    <div class="d">bis ${esc(formatDE(x.end))}</div><div></div>
    <div class="bar" aria-hidden="true"><i class="${st.state}" style="width:${st.days < 0 ? 100 : left}%"></i></div>
    <div class="b">${esc(x.basis)}</div>
  </div>`;
}

function bindReceiptForm(onSubmit) {
  const form = $('#rform');
  const update = () => { $('#fristPreview').innerHTML = fristPreviewHTML(readForm(form)); };
  for (const b of $$('[data-channel]', form)) b.addEventListener('click', () => {
    for (const x of $$('[data-channel]', form)) x.setAttribute('aria-pressed', String(x === b));
    $('#deliveryWrap').hidden = b.dataset.channel !== 'online';
    update();
  });
  form.addEventListener('input', update);
  form.addEventListener('change', update);
  update();
  let busy = false;
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (busy) return;
    const d = readForm(form);
    const errors = validateReceipt(d);
    for (const el of $$('.invalid', form)) el.classList.remove('invalid');
    for (const el of $$('.field-error', form)) el.remove();
    const errBox = $('#formError');
    const keys = Object.keys(errors);
    if (keys.length) {
      for (const k of keys) {
        const input = form.querySelector('#f-' + k);
        if (input) {
          input.classList.add('invalid');
          input.setAttribute('aria-invalid', 'true');
          const p = document.createElement('div');
          p.className = 'error field-error';
          p.textContent = errors[k];
          input.insertAdjacentElement('afterend', p);
        }
      }
      errBox.textContent = 'Bitte prüfe die markierten Felder.';
      errBox.hidden = false;
      form.querySelector('#f-' + keys[0])?.focus();
      return;
    }
    errBox.hidden = true;
    busy = true;
    $('#saveBtn').disabled = true;
    try {
      delete d.priceRaw;
      await onSubmit(d);
    } catch (err) {
      console.error(err);
      errBox.textContent = 'Speichern hat nicht geklappt: ' + (err.message || err) + (err.name === 'QuotaExceededError' ? ' Der Speicher ist voll.' : '');
      errBox.hidden = false;
    } finally {
      busy = false;
      const b = $('#saveBtn');
      if (b) b.disabled = false;
    }
  });
}

// ---------- Beleg hinzufügen ----------

async function renderAdd(token) {
  setTitle('Beleg hinzufügen', false);
  setTab('neu');
  const d = state.draft;
  if (d && d.stage === 'form') return renderDraftForm(token);
  state.draft = null;
  view.innerHTML = `
    <p class="muted">Fotografiere den Kassenbon oder wähle ein Foto oder eine PDF-Rechnung. Die App liest Händler, Datum und Betrag aus. Du prüfst danach alles.</p>
    <div class="pick">
      <label class="btn block">${ICONS.camera} Kassenbon fotografieren<input type="file" id="camInput" accept="image/*" capture="environment" aria-label="Kassenbon fotografieren"></label>
      <label class="btn ghost block">${ICONS.file} Foto oder PDF auswählen<input type="file" id="fileInput" accept="image/*,application/pdf,.pdf" aria-label="Foto oder PDF auswählen"></label>
      <button class="btn plain block" id="manualBtn" type="button">${ICONS.pen} Ohne Beleg von Hand eintragen</button>
    </div>
    <div class="card" style="margin-top:20px">
      <h2>Tipps für gute Fotos</h2>
      <p class="small">Lege den Bon flach auf einen dunklen Untergrund, achte auf gutes Licht und fotografiere ihn von oben, ganz im Bild.</p>
      <p class="small muted" style="margin:0">Online-Rechnung im Mail-Postfach? In der Mail-App die PDF antippen, „In Dateien sichern“ wählen und hier über „Foto oder PDF auswählen“ öffnen.</p>
    </div>`;
  const onFile = e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (f) processFile(f);
  };
  $('#camInput').addEventListener('change', onFile);
  $('#fileInput').addEventListener('change', onFile);
  $('#manualBtn').addEventListener('click', () => {
    state.draft = { stage: 'form', values: emptyReceipt(), files: [], ocrText: '', note: '' };
    renderDraftForm(state.renderToken);
  });
}

const MAX_FILE = 30 * 1024 * 1024;

async function processFile(file) {
  const token = state.renderToken;
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
  const isImg = !isPdf && (/^image\//.test(file.type) || /\.(jpe?g|png|heic|heif|webp|gif)$/i.test(file.name || ''));
  if (!isPdf && !isImg) { toast('Bitte ein Foto oder eine PDF-Datei wählen.', true); return; }
  if (file.size > MAX_FILE) { toast('Die Datei ist zu groß (max. 30 MB).', true); return; }
  view.innerHTML = `
    <div class="card">
      <h2 id="procTitle">Beleg wird gelesen …</h2>
      <div id="procPreview"></div>
      <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i id="procBar"></i></div>
      <p class="muted small" id="procText">Einen Moment bitte. Beim ersten Mal lädt die Texterkennung (ca. 10 MB), danach geht es schneller.</p>
      <button class="btn plain block" id="skipOcr" type="button">Überspringen und von Hand eintragen</button>
    </div>`;
  let skipped = false;
  const values = emptyReceipt();
  const draft = { stage: 'form', values, files: [], ocrText: '', note: '' };
  const progress = (p, t) => {
    if (token !== state.renderToken || skipped) return;
    const bar = $('#procBar');
    if (bar) { bar.style.width = Math.round(p * 100) + '%'; bar.parentElement.setAttribute('aria-valuenow', String(Math.round(p * 100))); }
    if (t && $('#procText')) $('#procText').textContent = t + ' …';
  };
  let stored = null;
  let thumbSource = null;
  try {
    const ocr = await import('./ocr.js');
    if (isPdf) {
      stored = { id: db.uid(), kind: 'beleg', name: file.name || 'Rechnung.pdf', type: 'application/pdf', blob: file, addedAt: new Date().toISOString() };
      $('#procPreview').innerHTML = `<p>${ICONS.file} ${esc(file.name || 'PDF')}</p>`;
    } else {
      progress(0.02, 'Foto wird vorbereitet');
      const small = await ocr.shrinkImage(file, 2000, 0.85);
      stored = { id: db.uid(), kind: 'beleg', name: 'Beleg.jpg', type: 'image/jpeg', blob: small, addedAt: new Date().toISOString() };
      thumbSource = small;
      if ($('#procPreview')) $('#procPreview').innerHTML = `<img class="preview-img" alt="Dein Beleg" src="${objectURL(small)}">`;
    }
    draft.files = [stored];
    $('#skipOcr')?.addEventListener('click', () => {
      skipped = true;
      draft.note = 'Texterkennung übersprungen. Bitte trage die Angaben selbst ein.';
      state.draft = draft;
      if (token === state.renderToken) renderDraftForm(token);
    });
    let text = '';
    if (isPdf) {
      const res = await ocr.readPdf(file, progress);
      text = res.text;
      thumbSource = res.thumb;
    } else {
      text = await ocr.recognizeImage(stored.blob, progress);
    }
    if (skipped || token !== state.renderToken) return;
    draft.ocrText = text;
    const parsed = parseReceiptText(text);
    if (parsed.merchant) values.merchant = parsed.merchant;
    if (parsed.purchaseDate) values.purchaseDate = parsed.purchaseDate;
    if (parsed.total) values.price = parsed.total;
    if (parsed.product) values.product = parsed.product;
    if (parsed.category) values.category = parsed.category;
    if (parsed.channel === 'online' && isPdf) values.channel = 'online';
    const found = [parsed.merchant && 'Händler', parsed.purchaseDate && 'Datum', parsed.total && 'Betrag', parsed.product && 'Produkt'].filter(Boolean);
    draft.note = found.length
      ? `Erkannt: ${found.join(', ')}. Bitte prüfe die Angaben, vor allem den Produktnamen.`
      : 'Auf dem Beleg konnte nichts sicher erkannt werden. Bitte trage die Angaben selbst ein.';
    draft.products = parsed.products;
  } catch (err) {
    console.error(err);
    if (skipped || token !== state.renderToken) return;
    if (!stored) { toast('Die Datei konnte nicht gelesen werden: ' + (err.message || err), true); renderAdd(token); return; }
    draft.note = 'Die Texterkennung hat nicht geklappt. Bitte trage die Angaben selbst ein. Der Beleg wird trotzdem gespeichert.';
  }
  if (thumbSource) draft.thumb = await makeThumb(thumbSource);
  if (skipped || token !== state.renderToken) return;
  state.draft = draft;
  renderDraftForm(token);
}

function renderDraftForm(token) {
  const d = state.draft;
  setTitle('Beleg prüfen', false);
  const img = d.files.find(f => f.type.startsWith('image/'));
  const pdf = d.files.find(f => f.type === 'application/pdf');
  const productChoices = (d.products || []).slice(0, 8);
  view.innerHTML = `
    ${img ? `<img class="preview-img" alt="Dein Beleg" src="${objectURL(img.blob)}">` : ''}
    ${pdf ? `<p class="small">${ICONS.file} ${esc(pdf.name)}</p>` : ''}
    ${d.note ? `<div class="banner info"><div>${esc(d.note)}</div></div>` : ''}
    ${productChoices.length > 1 ? `<div class="card"><p class="small" style="margin-bottom:8px"><b>Erkannte Positionen</b> (tippen, um als Produkt zu übernehmen):</p><div class="chips" style="flex-wrap:wrap;margin:0;padding:0">${productChoices.map((p, i) => `<button type="button" class="chip" data-prod="${i}">${esc(p.name)} · ${esc(formatEuro(p.price))}</button>`).join('')}</div></div>` : ''}
    ${receiptFormHTML(d.values)}
    ${d.ocrText ? `<details class="ocr"><summary>Erkannten Text anzeigen</summary><pre>${esc(d.ocrText)}</pre></details>` : ''}
    <button class="btn plain block" id="cancelDraft" type="button">Verwerfen</button>`;
  for (const b of $$('[data-prod]')) b.addEventListener('click', () => {
    const p = productChoices[+b.dataset.prod];
    $('#f-product').value = p.name;
    $('#f-price').value = (p.price / 100).toFixed(2).replace('.', ',');
    $('#f-product').dispatchEvent(new Event('input', { bubbles: true }));
  });
  $('#rform').addEventListener('input', () => { d.values = { ...d.values, ...readFormSafe() }; });
  $('#cancelDraft').addEventListener('click', async () => {
    if (await confirmDialog('Beleg verwerfen?', 'Die Angaben und das Foto werden nicht gespeichert.', 'Verwerfen')) {
      state.draft = null;
      renderAdd(state.renderToken);
    }
  });
  bindReceiptForm(async values => {
    const now = new Date().toISOString();
    const r = { id: db.uid(), ...values, createdAt: now, updatedAt: now, ocrText: d.ocrText || '', thumb: d.thumb || null };
    await db.saveReceiptWithFiles(r, d.files);
    state.draft = null;
    toast('Beleg gespeichert');
    go('beleg/' + r.id, true);
  });
}

function readFormSafe() {
  try { const v = readForm($('#rform')); delete v.priceRaw; return v; } catch { return {}; }
}

// ---------- Beleg-Detail ----------

async function renderDetail(token, id) {
  setTab('tresor');
  const r = await db.getReceipt(id);
  if (!r) { setTitle('Nicht gefunden', true); view.innerHTML = '<div class="empty"><h2>Beleg nicht gefunden</h2><p>Vielleicht wurde er gelöscht.</p><a class="btn" href="#tresor">Zum Tresor</a></div>'; return; }
  const files = await db.getFiles(id);
  if (token !== state.renderToken) return;
  setTitle(r.product || 'Beleg', true);
  const today = todayISO();
  const deadlines = computeDeadlines(r);
  const main = files.find(f => f.kind === 'beleg');
  const others = files.filter(f => f !== main);
  const KIND = { beleg: 'Beleg', anleitung: 'Bedienungsanleitung', garantiekarte: 'Garantiekarte', sonstiges: 'Sonstiges' };
  let mainHTML = '';
  if (main && main.type.startsWith('image/') && main.blob) mainHTML = `<img class="photo" id="mainPhoto" alt="Beleg von ${esc(r.product)}" src="${objectURL(main.blob)}">`;
  else if (main && main.type === 'application/pdf') mainHTML = `${r.thumb ? `<img class="photo" id="mainPhoto" alt="Rechnung" src="${esc(r.thumb)}">` : ''}<p><button class="btn ghost block" data-open="${esc(main.id)}">${ICONS.file} Rechnung (PDF) öffnen</button></p>`;

  view.innerHTML = `
    ${mainHTML}
    <div class="card">
      <dl class="facts">
        ${r.merchant ? `<dt>Händler</dt><dd>${esc(r.merchant)}</dd>` : ''}
        <dt>Gekauft am</dt><dd>${esc(formatDE(r.purchaseDate))}${r.channel === 'online' ? ' (online)' : ''}</dd>
        ${r.channel === 'online' && r.deliveryDate ? `<dt>Erhalten am</dt><dd>${esc(formatDE(r.deliveryDate))}</dd>` : ''}
        ${r.price ? `<dt>Preis</dt><dd>${esc(formatEuro(r.price))}</dd>` : ''}
        ${r.category ? `<dt>Kategorie</dt><dd>${esc(r.category)}</dd>` : ''}
        ${r.serialNumber ? `<dt>Seriennummer</dt><dd>${esc(r.serialNumber)}</dd>` : ''}
        ${r.notes ? `<dt>Notizen</dt><dd style="white-space:pre-wrap">${esc(r.notes)}</dd>` : ''}
      </dl>
    </div>
    <div class="card">
      <h2>Fristen</h2>
      ${deadlines.length ? deadlines.map(x => deadlineHTML(x, today)).join('') : '<p class="muted">Für diesen Beleg sind keine Fristen eingetragen.</p>'}
      ${deadlines.some(x => x.end >= today) ? `<button class="btn ghost block" data-act="cal" style="margin-top:12px">${ICONS.cal} In den Kalender eintragen</button><p class="muted small" style="margin:8px 0 0">Mit Erinnerung 30 und 7 Tage vor Ablauf.</p>` : ''}
    </div>
    <a class="btn block" href="#brief/${encodeURIComponent(r.id)}">${ICONS.mail} Problem mit dem Produkt? Brief schreiben</a>
    <div class="card" style="margin-top:12px">
      <h2>Dokumente</h2>
      <div class="files">
        ${files.length ? files.map(f => `<div class="file">${f.type === 'application/pdf' ? ICONS.file : ICONS.receipt}<span class="name">${esc(KIND[f.kind] || 'Dokument')}: ${esc(f.name)}</span><button data-open="${esc(f.id)}">Öffnen</button>${f !== main ? `<button class="del" data-delfile="${esc(f.id)}" aria-label="${esc(f.name)} entfernen">Entfernen</button>` : ''}</div>`).join('') : '<p class="muted small">Noch keine Dokumente.</p>'}
      </div>
      <div class="grid2" style="margin-top:12px">
        <select id="attKind" aria-label="Art des Dokuments">
          <option value="${main ? 'garantiekarte' : 'beleg'}">${main ? 'Garantiekarte' : 'Beleg'}</option>
          <option value="anleitung">Bedienungsanleitung</option>
          ${main ? '' : '<option value="garantiekarte">Garantiekarte</option>'}
          <option value="sonstiges">Sonstiges</option>
        </select>
        <label class="btn ghost" style="position:relative;overflow:hidden">Dokument anhängen<input type="file" id="attInput" accept="image/*,application/pdf,.pdf" style="position:absolute;inset:0;opacity:0;font-size:0;cursor:pointer" aria-label="Dokument anhängen"></label>
      </div>
    </div>
    <div class="row" style="margin-top:8px">
      <a class="btn ghost" style="flex:1" href="#bearbeiten/${encodeURIComponent(r.id)}">${ICONS.pen} Bearbeiten</a>
      <button class="btn danger-ghost" style="flex:1" data-act="delete" type="button">Löschen</button>
    </div>`;

  const byId = Object.fromEntries(files.map(f => [f.id, f]));
  $('#mainPhoto')?.addEventListener('click', () => { if (main) openFile(main, r); });
  for (const b of $$('[data-open]')) b.addEventListener('click', () => openFile(byId[b.dataset.open], r));
  for (const b of $$('[data-delfile]')) b.addEventListener('click', async () => {
    const f = byId[b.dataset.delfile];
    if (await confirmDialog('Dokument entfernen?', `„${f.name}“ wird aus dem Tresor gelöscht.`, 'Entfernen')) {
      await db.deleteFile(f.id);
      toast('Dokument entfernt');
      router();
    }
  });
  $('[data-act="cal"]')?.addEventListener('click', () => exportCalendar([r], 'fristen-' + safeName(r.product)));
  $('[data-act="delete"]').addEventListener('click', async () => {
    if (await confirmDialog('Beleg löschen?', `„${r.product || 'Beleg'}“ und alle Dokumente dazu werden endgültig gelöscht.`)) {
      await db.deleteReceipt(r.id);
      toast('Beleg gelöscht');
      go('tresor', true);
    }
  });
  $('#attInput').addEventListener('change', async e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > MAX_FILE) { toast('Die Datei ist zu groß (max. 30 MB).', true); return; }
    const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');
    try {
      let blob = f, type = isPdf ? 'application/pdf' : f.type, name = f.name || (isPdf ? 'Dokument.pdf' : 'Foto.jpg');
      if (!isPdf) {
        const { shrinkImage } = await import('./ocr.js');
        blob = await shrinkImage(f, 2000, 0.85);
        type = 'image/jpeg';
        name = name.replace(/\.(heic|heif|png|webp|gif)$/i, '.jpg');
      }
      const kind = $('#attKind').value;
      await db.putFile({ id: db.uid(), receiptId: r.id, kind, name, type, blob, addedAt: new Date().toISOString() });
      if (kind === 'beleg' && !r.thumb && !isPdf) {
        r.thumb = await makeThumb(blob);
        r.updatedAt = new Date().toISOString();
        await db.putReceipt(r);
      }
      toast('Dokument angehängt');
      router();
    } catch (err) {
      console.error(err);
      toast('Anhängen hat nicht geklappt: ' + (err.message || err), true);
    }
  });
}

function openFile(f, r) {
  if (!f || !f.blob) { toast('Die Datei fehlt.', true); return; }
  const url = objectURL(f.blob);
  const v = document.createElement('div');
  v.className = 'viewer';
  v.setAttribute('role', 'dialog');
  v.setAttribute('aria-label', f.name);
  const isImg = f.type.startsWith('image/');
  v.innerHTML = `<div class="vbar"><button type="button" data-v="close">Schließen</button><button type="button" data-v="share">${isImg ? 'Teilen' : 'Teilen / Öffnen'}</button></div>
    <div class="vbody">${isImg ? `<img alt="${esc(f.name)}" src="${url}">` : `<iframe title="${esc(f.name)}" src="${url}"></iframe>`}</div>`;
  document.body.appendChild(v);
  const close = () => { v.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  v.querySelector('[data-v="close"]').addEventListener('click', close);
  v.querySelector('[data-v="share"]').addEventListener('click', () => deliverFile(f.blob, f.name || `${safeName(r.product)}.${isImg ? 'jpg' : 'pdf'}`));
  v.querySelector('[data-v="close"]').focus();
}

// ---------- Bearbeiten ----------

async function renderEdit(token, id) {
  setTab('tresor');
  const r = await db.getReceipt(id);
  if (token !== state.renderToken) return;
  if (!r) { go('tresor', true); return; }
  setTitle('Beleg bearbeiten', true);
  view.innerHTML = receiptFormHTML(r);
  bindReceiptForm(async values => {
    const updated = { ...r, ...values, updatedAt: new Date().toISOString() };
    await db.putReceipt(updated);
    toast('Änderungen gespeichert');
    go('beleg/' + r.id, true);
  });
}

// ---------- Brief-Assistent ----------

async function renderLetter(token, id, type) {
  setTab('tresor');
  const r = await db.getReceipt(id);
  if (token !== state.renderToken) return;
  if (!r) { go('tresor', true); return; }
  const deadlines = computeDeadlines(r);
  if (!type || !LETTER_TYPES[type]) {
    setTitle('Brief schreiben', true);
    const sug = suggestLetters(r, deadlines, end => deadlineStatus(end));
    view.innerHTML = `
      <p>Worum geht es bei <b>${esc(r.product || 'deinem Produkt')}</b>? Wähle eine Vorlage. Die App füllt sie mit deinen Angaben aus.</p>
      ${sug.map(s => `<button class="option ${s.open ? 'open' : ''}" data-type="${s.type}"><b>${esc(LETTER_TYPES[s.type].title)}</b><span>${esc(LETTER_TYPES[s.type].intro)}</span><span style="margin-top:6px;color:inherit"><span class="badge ${s.state}">${esc(s.note)}</span></span></button>`).join('')}
      <p class="disclaimer">Die Vorlagen sind allgemeine Musterbriefe und keine Rechtsberatung. Ob in deinem Fall ein Anspruch besteht, prüft die App nicht. Im Zweifel hilft die Verbraucherzentrale.</p>`;
    for (const b of $$('[data-type]')) b.addEventListener('click', () => go(`brief/${r.id}/${b.dataset.type}`));
    return;
  }
  const T = LETTER_TYPES[type];
  setTitle(T.short, true);
  state.profile = await db.getSetting('profile', {}) || {};
  const files = await db.getFiles(r.id);
  if (token !== state.renderToken) return;
  const receiptImg = files.find(f => f.kind === 'beleg' && f.type.startsWith('image/'));
  const p = state.profile;
  const draftKey = `letter-${r.id}-${type}`;
  const saved = await db.getSetting(draftKey, null) || {};
  const ans = saved.answers || {};
  const rec = saved.recipient || { name: r.merchant || '' };
  const fieldHTML = q => {
    let val = ans[q.id];
    if (val === undefined) val = q.from ? (r[q.from] || '') : (q.value ?? '');
    if (q.type === 'textarea') return `<label class="field"><span>${esc(q.label)}${q.required ? ' *' : ''}</span><textarea id="q-${q.id}" placeholder="${esc(q.placeholder || '')}">${esc(val)}</textarea></label>`;
    if (q.type === 'select') return `<label class="field"><span>${esc(q.label)}</span><select id="q-${q.id}">${q.options.map(o => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
    return `<label class="field"><span>${esc(q.label)}</span><input id="q-${q.id}" type="${q.type === 'number' ? 'number' : q.type}" ${q.type === 'number' ? 'inputmode="numeric" min="1" max="90"' : ''} ${q.type === 'date' ? `max="${todayISO()}"` : ''} value="${esc(val)}" autocomplete="off"></label>`;
  };
  view.innerHTML = `<div id="letterRoot">
    <p class="muted">${esc(T.intro)}</p>
    <div class="card">
      <h2>Deine Angaben</h2>
      ${T.questions.map(fieldHTML).join('')}
    </div>
    <div class="card">
      <h2>Empfänger</h2>
      <p class="muted small">${esc(T.recipientHint)}</p>
      <label class="field"><span>Name / Firma</span><input id="r-name" value="${esc(rec.name || '')}" autocomplete="organization"></label>
      <label class="field"><span>Adresse</span><textarea id="r-address" rows="3" placeholder="Straße und Hausnummer&#10;PLZ Ort">${esc(rec.address || '')}</textarea></label>
      <label class="field"><span>E-Mail (optional)</span><input id="r-email" type="email" inputmode="email" value="${esc(rec.email || '')}" autocomplete="off"></label>
    </div>
    <div class="card">
      <h2>Absender (du)</h2>
      ${!p.name ? '<p class="muted small">Wird für künftige Briefe gespeichert.</p>' : ''}
      <label class="field"><span>Dein Name</span><input id="p-name" value="${esc(p.name || '')}" autocomplete="name"></label>
      <label class="field"><span>Straße und Hausnummer</span><input id="p-street" value="${esc(p.street || '')}" autocomplete="street-address"></label>
      <label class="field"><span>PLZ und Ort</span><input id="p-city" value="${esc(p.city || '')}" autocomplete="off"></label>
      <label class="field"><span>Deine E-Mail (optional)</span><input id="p-email" type="email" inputmode="email" value="${esc(p.email || '')}" autocomplete="email"></label>
    </div>
    <h2>Vorschau</h2>
    <div class="letter" id="letterPreview"></div>
    <p class="error" id="letterError" role="alert" hidden></p>
    <div class="stack" style="margin-top:14px">
      <button class="btn block" data-act="pdf" type="button">${ICONS.share} Als PDF speichern oder teilen</button>
      <button class="btn ghost block" data-act="mail" type="button">${ICONS.mail} Als E-Mail öffnen</button>
      <button class="btn ghost block" data-act="copy" type="button">${ICONS.copy} Text kopieren</button>
    </div>
    ${receiptImg ? '<label class="row small" style="margin-top:12px;min-height:44px"><input type="checkbox" id="attachReceipt" checked style="width:22px;min-height:22px;height:22px"> Foto des Belegs als Anlage an die PDF hängen</label>' : ''}
    <p class="disclaimer">Musterbrief, keine Rechtsberatung. Bitte prüfe den Text vor dem Versand. Schicke wichtige Briefe am besten per Einschreiben oder bewahre die E-Mail auf.</p></div>`;

  const collect = () => {
    const answers = {};
    for (const q of T.questions) answers[q.id] = $('#q-' + q.id).value.trim();
    const recipient = { name: $('#r-name').value.trim(), address: $('#r-address').value.trim(), email: $('#r-email').value.trim() };
    const profile = { name: $('#p-name').value.trim(), street: $('#p-street').value.trim(), city: $('#p-city').value.trim(), email: $('#p-email').value.trim() };
    return { answers, recipient, profile };
  };
  let saveTimer = null;
  const update = () => {
    const c = collect();
    const letter = buildLetter(type, r, c.answers, c.profile, c.recipient);
    $('#letterPreview').textContent = letter.full;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try {
        await db.setSetting(draftKey, { answers: c.answers, recipient: c.recipient });
        const cur = await db.getSetting('profile', {}) || {};
        await db.setSetting('profile', { ...cur, ...c.profile });
      } catch (e) { console.error(e); }
    }, 300);
    return { letter, c };
  };
  $('#letterRoot').addEventListener('input', update);
  $('#letterRoot').addEventListener('change', update);
  update();

  const check = () => {
    const { letter, c } = update();
    const missing = T.questions.filter(q => q.required && !c.answers[q.id]);
    const err = $('#letterError');
    if (missing.length) {
      err.textContent = `Bitte ausfüllen: ${missing.map(q => q.label.replace(/\?$/, '')).join(', ')}.`;
      err.hidden = false;
      $('#q-' + missing[0].id).focus();
      return null;
    }
    if (!c.profile.name) {
      err.textContent = 'Bitte gib deinen Namen als Absender an.';
      err.hidden = false;
      $('#p-name').focus();
      return null;
    }
    err.hidden = true;
    return { letter, c };
  };

  $('[data-act="pdf"]').addEventListener('click', async e => {
    const ok = check();
    if (!ok) return;
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const { letterToPdf } = await import('./letterpdf.js');
      const attach = $('#attachReceipt')?.checked ? receiptImg.blob : null;
      const pdf = await letterToPdf(ok.letter, attach);
      const res = await deliverFile(pdf, `${safeName(T.short)}-${safeName(r.product)}.pdf`, { title: ok.letter.subject });
      if (res === 'downloaded') toast('PDF wurde gespeichert');
    } catch (err) {
      console.error(err);
      toast('PDF konnte nicht erstellt werden: ' + (err.message || err), true);
    } finally { btn.disabled = false; }
  });
  $('[data-act="mail"]').addEventListener('click', () => {
    const ok = check();
    if (!ok) return;
    const to = ok.c.recipient.email || '';
    const body = `${ok.letter.body}\n\n${[ok.c.profile.name, ok.c.profile.street, ok.c.profile.city].filter(Boolean).join('\n')}`;
    location.href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(ok.letter.subject)}&body=${encodeURIComponent(body)}`;
  });
  $('[data-act="copy"]').addEventListener('click', async () => {
    const ok = check();
    if (!ok) return;
    try {
      await navigator.clipboard.writeText(ok.letter.full);
      toast('Text kopiert');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = ok.letter.full;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); toast('Text kopiert'); } catch { toast('Kopieren nicht möglich. Bitte Text in der Vorschau markieren.', true); }
      ta.remove();
    }
  });
}

// ---------- Einstellungen ----------

async function renderSettings(token) {
  setTitle('Profil & Daten', false);
  setTab('einstellungen');
  await reloadReceipts();
  const p = await db.getSetting('profile', {}) || {};
  const files = await db.getAllFiles();
  const bytes = files.reduce((s, f) => s + (f.blob ? f.blob.size : 0), 0);
  let persisted = null;
  try { persisted = await navigator.storage?.persisted?.(); } catch { /* egal */ }
  view.innerHTML = `
    <div class="card">
      <h2>Dein Absender für Briefe</h2>
      <form id="pform">
        <label class="field"><span>Name</span><input id="p-name" value="${esc(p.name || '')}" autocomplete="name"></label>
        <label class="field"><span>Straße und Hausnummer</span><input id="p-street" value="${esc(p.street || '')}" autocomplete="street-address"></label>
        <label class="field"><span>PLZ und Ort</span><input id="p-city" value="${esc(p.city || '')}" autocomplete="off"></label>
        <label class="field"><span>E-Mail</span><input id="p-email" type="email" inputmode="email" value="${esc(p.email || '')}" autocomplete="email"></label>
        <button class="btn block" type="submit">Speichern</button>
      </form>
    </div>
    <div class="card">
      <h2>Deine Daten</h2>
      <p>${state.receipts.length} ${state.receipts.length === 1 ? 'Beleg' : 'Belege'}, ${files.length} ${files.length === 1 ? 'Dokument' : 'Dokumente'}, ${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB.</p>
      <p class="muted small">Alles ist nur auf diesem Gerät gespeichert. Wenn du die App löschst oder das Handy wechselst, sind die Daten weg. Erstelle deshalb ab und zu eine Sicherung, zum Beispiel in iCloud Drive.${persisted === false && !isStandalone() && isIOS() ? ' <b>Wichtig:</b> Lege die App auf den Home-Bildschirm, sonst kann Safari die Daten nach einigen Wochen ohne Nutzung löschen.' : ''}</p>
      <div class="stack">
        <button class="btn ghost block" data-act="export" type="button">${ICONS.share} Sicherung erstellen</button>
        <label class="btn ghost block" style="position:relative;overflow:hidden">Sicherung wiederherstellen<input type="file" id="importInput" accept="application/json,.json" style="position:absolute;inset:0;opacity:0;font-size:0;cursor:pointer" aria-label="Sicherung wiederherstellen"></label>
        <button class="btn danger-ghost block" data-act="wipe" type="button">Alle Daten löschen</button>
      </div>
    </div>
    <div class="card">
      <h2>App auf dem iPhone installieren</h2>
      <p class="small">1. Diese Seite in <b>Safari</b> öffnen.<br>2. Unten auf <b>Teilen</b> tippen (Quadrat mit Pfeil).<br>3. <b>„Zum Home-Bildschirm“</b> wählen und <b>Hinzufügen</b> tippen.</p>
      <p class="muted small" style="margin:0">Danach startest du den Tresor wie jede andere App. Er funktioniert auch ohne Internet.</p>
    </div>
    <div class="card">
      <h2>Datenschutz und Hinweise</h2>
      <p class="small">Fotos, Texterkennung und Briefe laufen komplett auf deinem Gerät. Es gibt kein Konto, keine Werbung und kein Tracking.</p>
      <p class="small">Fristen werden nach den Angaben berechnet, die du einträgst. Prüfe wichtige Fristen bitte selbst. Musterbriefe sind keine Rechtsberatung.</p>
      <p class="muted small" style="margin:0">Version ${APP_VERSION}</p>
    </div>`;

  $('#pform').addEventListener('submit', async e => {
    e.preventDefault();
    const np = { name: $('#p-name').value.trim(), street: $('#p-street').value.trim(), city: $('#p-city').value.trim(), email: $('#p-email').value.trim() };
    await db.setSetting('profile', np);
    toast('Gespeichert');
  });
  $('[data-act="export"]').addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const data = await db.exportBackup();
      const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
      const res = await deliverFile(blob, `garantie-tresor-sicherung-${todayISO()}.json`, { title: 'Garantie-Tresor Sicherung' });
      if (res !== 'aborted') { await db.setSetting('lastBackup', todayISO()); toast('Sicherung erstellt'); }
    } catch (err) {
      console.error(err);
      toast('Sicherung fehlgeschlagen: ' + (err.message || err), true);
    } finally { btn.disabled = false; }
  });
  $('#importInput').addEventListener('change', async e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!(await confirmDialog('Sicherung wiederherstellen?', `${Array.isArray(data.receipts) ? data.receipts.length : 0} Belege werden in den Tresor geladen. Belege, die es schon gibt, werden durch die Version aus der Sicherung ersetzt.`, 'Wiederherstellen'))) return;
      const res = await db.importBackup(data);
      toast(`${res.receipts} ${res.receipts === 1 ? 'Beleg' : 'Belege'} wiederhergestellt`);
      router();
    } catch (err) {
      if (!(err instanceof SyntaxError)) console.error(err);
      toast(err instanceof SyntaxError ? 'Die Datei ist keine gültige Sicherung.' : (err.message || String(err)), true);
    }
  });
  $('[data-act="wipe"]').addEventListener('click', async () => {
    if (!(await confirmDialog('Wirklich alle Daten löschen?', 'Alle Belege, Fotos, Dokumente und dein Absender werden endgültig von diesem Gerät gelöscht. Das kann nicht rückgängig gemacht werden.', 'Alles löschen'))) return;
    await db.clearAll();
    state.draft = null;
    toast('Alle Daten gelöscht');
    go('home', true);
  });
}

// ---------- Start ----------

async function start() {
  try {
    await db.openDB();
  } catch (e) {
    view.innerHTML = `<div class="card"><h2>Speichern nicht möglich</h2><p>${esc(e.message || e)}</p><p class="muted small">Im privaten Modus von Safari kann die App keine Daten speichern. Bitte öffne sie in einem normalen Tab.</p></div>`;
    return;
  }
  try { if (navigator.storage?.persist) await navigator.storage.persist(); } catch { /* optional */ }
  window.addEventListener('hashchange', router);
  await router();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('sw.js').catch(err => console.warn('Service Worker:', err));
  }
}

start();

// Für Tests
export { DEADLINE_TYPES };
