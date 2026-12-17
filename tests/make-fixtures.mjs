// Erzeugt Testdateien: Foto eines Kassenbons (JPG) und eine PDF-Rechnung.
import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ viewport: { width: 700, height: 1100 } });
await p.setContent(`<html><body style="margin:0;background:#555;display:grid;place-items:center;height:1100px">
<pre style="background:#fbfaf6;padding:40px 36px;font:22px/1.45 'Courier New',monospace;color:#222;transform:rotate(-1.5deg);margin:0">
      MediaMarkt
 Media Markt TV-HiFi-Elektro GmbH
 Musterstrasse 12, 80331 Muenchen

 PHILIPS AIRFRYER XXL    249,00 A
 GARANTIEVERL. 3J         29,99 A

 SUMME EUR               278,99
 EC-Karte                278,99

 MwSt 19%  A   44,54
 Datum: 14.11.2026  15:32
 Bon-Nr. 4711  Kasse 3

 Vielen Dank fuer Ihren Einkauf!
</pre></body></html>`);
await p.screenshot({ path: path.join(dir, 'bon.jpg'), type: 'jpeg', quality: 85 });
await p.setContent(`<html><body style="font:14px Arial;padding:40px">
<h2>Rechnung</h2><p>Beispielshop GmbH, www.beispielshop.de</p>
<p>Bestellnummer: 304-1234567-7654321<br>Rechnungsdatum 03.12.2026<br>Lieferdatum 05.12.2026</p>
<table><tr><td>Sony WH-1000XM5 Kopfhörer</td><td>1 Stk.</td><td>299,00 €</td></tr>
<tr><td>Versand</td><td></td><td>0,00 €</td></tr></table>
<p><b>Gesamtbetrag 299,00 €</b></p><p>enthaltene USt 47,74 €</p></body></html>`);
await p.pdf({ path: path.join(dir, 'rechnung.pdf'), format: 'A4' });
await b.close();
console.log('ok');
