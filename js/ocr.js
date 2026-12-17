// Texterkennung direkt auf dem Gerät (tesseract.js) und Text aus PDFs (pdf.js).
// Es werden keine Bilder oder Texte an einen Server geschickt.

const BASE = new URL('../vendor/', import.meta.url).href;
let workerPromise = null;
let pdfjsPromise = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Konnte ' + src + ' nicht laden'));
    document.head.appendChild(s);
  });
}

async function getWorker(onProgress) {
  if (!workerPromise) {
    workerPromise = (async () => {
      if (!self.Tesseract) await loadScript(BASE + 'tesseract/tesseract.min.js');
      const w = await self.Tesseract.createWorker('deu', 1, {
        workerPath: BASE + 'tesseract/worker.min.js',
        corePath: BASE + 'tesseract/core/',
        langPath: BASE + 'tesseract/lang',
        gzip: true,
        cacheMethod: 'none',
        logger: m => currentLogger && currentLogger(m),
      });
      return w;
    })();
    workerPromise.catch(() => { workerPromise = null; });
  }
  currentLogger = onProgress;
  return workerPromise;
}
let currentLogger = null;

/** Erkennt Text auf einem Bild (Blob). onProgress(0..1, text) */
export async function recognizeImage(blob, onProgress = () => {}) {
  const worker = await getWorker(m => {
    if (m.status === 'recognizing text') onProgress(0.3 + 0.7 * (m.progress || 0), 'Text wird gelesen');
    else onProgress(0.3 * (m.progress || 0), 'Texterkennung wird geladen');
  });
  const prepared = await prepareForOcr(blob);
  const { data } = await worker.recognize(prepared);
  onProgress(1, 'Fertig');
  return data.text || '';
}

async function getPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import(BASE + 'pdfjs/pdf.min.mjs').then(m => {
      m.GlobalWorkerOptions.workerSrc = BASE + 'pdfjs/pdf.worker.min.mjs';
      return m;
    });
    pdfjsPromise.catch(() => { pdfjsPromise = null; });
  }
  return pdfjsPromise;
}

/** Liest Text aus einer PDF. Hat die PDF keinen Text (Scan), wird Seite 1 per OCR gelesen. */
export async function readPdf(blob, onProgress = () => {}) {
  onProgress(0.05, 'PDF wird geöffnet');
  const pdfjs = await getPdfjs();
  const buf = await blob.arrayBuffer();
  const task = pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false });
  const doc = await task.promise;
  try {
    let text = '';
    const pages = Math.min(doc.numPages, 3);
    for (let i = 1; i <= pages; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      let lastY = null;
      for (const it of tc.items) {
        if (!('str' in it)) continue;
        const y = it.transform ? Math.round(it.transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 2) text += '\n';
        else if (text && !text.endsWith('\n') && !text.endsWith(' ')) text += ' ';
        text += it.str;
        if (it.hasEOL) text += '\n';
        lastY = y;
      }
      text += '\n';
    }
    if (text.replace(/\s/g, '').length >= 20) {
      onProgress(1, 'Fertig');
      return { text, thumb: await renderPdfPage(doc, 1, 900) };
    }
    onProgress(0.2, 'Gescannte PDF, Text wird erkannt');
    const img = await renderPdfPage(doc, 1, 2000);
    const ocrText = await recognizeImage(img, (p, t) => onProgress(0.2 + 0.8 * p, t));
    return { text: ocrText, thumb: await shrinkImage(img, 900) };
  } finally {
    try { await task.destroy(); } catch { /* egal */ }
  }
}

async function renderPdfPage(doc, n, maxSide) {
  const page = await doc.getPage(n);
  const v1 = page.getViewport({ scale: 1 });
  const scale = Math.min(3, maxSide / Math.max(v1.width, v1.height));
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(vp.width);
  canvas.height = Math.round(vp.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
  return canvasToBlob(canvas, 'image/jpeg', 0.85);
}

function canvasToBlob(canvas, type, q) {
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Bild konnte nicht erstellt werden'))), type, q));
}

async function loadBitmap(blob) {
  if (self.createImageBitmap) {
    try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { /* Fallback unten */ }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Dieses Bildformat kann nicht gelesen werden. Bitte als JPG oder PNG versuchen.')); };
    img.src = url;
  });
}

/** Verkleinert ein Foto (spart Speicherplatz), Ergebnis JPEG. */
export async function shrinkImage(blob, maxSide = 1800, quality = 0.82) {
  const bmp = await loadBitmap(blob);
  const w = bmp.width, h = bmp.height;
  if (!w || !h) throw new Error('Das Bild ist leer.');
  const s = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * s));
  canvas.height = Math.max(1, Math.round(h * s));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  if (bmp.close) bmp.close();
  return canvasToBlob(canvas, 'image/jpeg', quality);
}

// Für die Texterkennung: Graustufen und Kontrast verstärken (hilft bei blassen Bons).
async function prepareForOcr(blob) {
  const bmp = await loadBitmap(blob);
  const w = bmp.width, h = bmp.height;
  const s = Math.min(1, 2200 / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * s));
  canvas.height = Math.max(1, Math.round(h * s));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  if (bmp.close) bmp.close();
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  let min = 255, max = 0;
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = g;
    if (g < min) min = g;
    if (g > max) max = g;
  }
  const range = Math.max(1, max - min);
  for (let i = 0; i < d.length; i += 4) {
    const v = ((d[i] - min) / range) * 255;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}
