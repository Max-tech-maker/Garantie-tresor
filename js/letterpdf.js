// Erzeugt aus einem Brief eine PDF (DIN A4) mit jsPDF.
const BASE = new URL('../vendor/', import.meta.url).href;
let loading = null;

function loadJsPDF() {
  if (self.jspdf) return Promise.resolve(self.jspdf);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = BASE + 'jspdf/jspdf.umd.min.js';
      s.onload = () => (self.jspdf ? resolve(self.jspdf) : reject(new Error('PDF-Modul fehlt')));
      s.onerror = () => { loading = null; reject(new Error('PDF-Modul konnte nicht geladen werden')); };
      document.head.appendChild(s);
    });
  }
  return loading;
}

/** letter: Ergebnis von buildLetter(). receiptImage: optional Blob (JPEG) als Anlage */
export async function letterToPdf(letter, receiptImage = null) {
  const { jsPDF } = await loadJsPDF();
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const left = 25, width = 165, bottom = 280;
  let y = 20;
  doc.setFont('helvetica', 'normal');

  const write = (text, size = 11, gap = 5.2, style = 'normal') => {
    doc.setFont('helvetica', style);
    doc.setFontSize(size);
    for (const para of String(text).split('\n')) {
      const lines = para === '' ? [''] : doc.splitTextToSize(para, width);
      for (const l of lines) {
        if (y > bottom) { doc.addPage(); y = 20; }
        doc.text(l, left, y);
        y += gap;
      }
    }
  };

  write(letter.sender, 9, 4.2);
  y = Math.max(y + 8, 50);
  write(letter.to, 11, 5.2);
  y = Math.max(y + 8, 95);
  doc.setFontSize(11);
  doc.text(letter.dateLine, left + width, y, { align: 'right' });
  y += 12;
  write(letter.subject, 11, 5.2, 'bold');
  y += 5;
  write(letter.body, 11, 5.2);

  if (receiptImage) {
    try {
      const url = await blobToDataURL(receiptImage);
      const dims = await imageSize(url);
      doc.addPage();
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text('Anlage: Kopie des Kaufbelegs', left, 20);
      const maxW = 160, maxH = 245;
      const s = Math.min(maxW / dims.w, maxH / dims.h);
      doc.addImage(url, 'JPEG', left, 28, dims.w * s, dims.h * s);
    } catch { /* Anlage optional */ }
  }
  return doc.output('blob');
}

function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

function imageSize(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = reject;
    img.src = url;
  });
}
