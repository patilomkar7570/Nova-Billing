import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';

async function buildInvoicePdfBlob(element: HTMLElement): Promise<Blob> {
  const canvas = await html2canvas(element, {
    scale: 2,
    useCORS: true,
    backgroundColor: '#FFFFFF',
    logging: false,
    windowWidth: element.scrollWidth,
  });

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidthMm = 210;
  const pageHeightMm = 297;
  const imgWidthMm = pageWidthMm;
  const imgHeightMm = (canvas.height * imgWidthMm) / canvas.width;

  // Fit standard invoices cleanly onto a single A4 page (never bleeding onto page 2).
  // Only paginate when the invoice genuinely exceeds ~1.45x A4 height (e.g., many line items).
  if (imgHeightMm <= pageHeightMm * 1.45) {
    const imgData = canvas.toDataURL('image/png', 1.0);
    const scale = Math.min(pageWidthMm / imgWidthMm, pageHeightMm / imgHeightMm);
    const drawW = imgWidthMm * scale;
    const drawH = imgHeightMm * scale;
    const offsetX = (pageWidthMm - drawW) / 2;
    pdf.addImage(imgData, 'PNG', offsetX, 0, drawW, drawH, undefined, 'FAST');
  } else {
    // Clean multi-page slicing with 8mm top/bottom margin per page
    const marginMm = 8;
    const usableHeightMm = pageHeightMm - marginMm * 2;
    const pxPerMm = canvas.width / pageWidthMm;
    const sliceHeightPx = Math.floor(usableHeightMm * pxPerMm);

    let yPx = 0;
    let pageIdx = 0;
    while (yPx < canvas.height) {
      const hPx = Math.min(sliceHeightPx, canvas.height - yPx);
      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = canvas.width;
      pageCanvas.height = hPx;
      const ctx = pageCanvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        ctx.drawImage(canvas, 0, yPx, canvas.width, hPx, 0, 0, canvas.width, hPx);
      }
      if (pageIdx > 0) pdf.addPage('a4', 'portrait');
      const sliceMm = hPx / pxPerMm;
      pdf.addImage(pageCanvas.toDataURL('image/png', 1.0), 'PNG', 0, marginMm, pageWidthMm, sliceMm, undefined, 'FAST');
      yPx += hPx;
      pageIdx += 1;
    }
  }

  return pdf.output('blob');
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export async function downloadInvoicePdf(element: HTMLElement, invoiceNumber: string): Promise<void> {
  const blob = await buildInvoicePdfBlob(element);
  const safeName = invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `NovaBilling_NovaBilling_${safeName}.pdf`;

  const pyApi = (window as unknown as { pywebview?: { api?: { save_pdf_file?: (name: string, b64: string) => Promise<boolean> } } }).pywebview?.api;
  if (pyApi?.save_pdf_file) {
    const b64 = await blobToBase64(blob);
    await pyApi.save_pdf_file(fileName, b64);
    return;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function sharePreparedPdfFile(
  file: File,
  invoiceNumber: string,
  customerName: string,
): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.share) return false;
  if (navigator.canShare && !navigator.canShare({ files: [file] })) return false;
  await navigator.share({
    title: `Invoice ${invoiceNumber} — Apex Realty`,
    text: customerName ? `Invoice ${invoiceNumber} for ${customerName}` : `Invoice ${invoiceNumber}`,
    files: [file],
  });
  return true;
}

export async function shareInvoicePdf(
  element: HTMLElement,
  invoiceNumber: string,
  customerName: string,
): Promise<{ status: 'shared' | 'downloaded' | 'needs_tap'; file?: File }> {
  const blob = await buildInvoicePdfBlob(element);
  const safeName = invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `NovaBilling_NovaBilling_${safeName}.pdf`;
  const file = new File([blob], fileName, { type: 'application/pdf' });

  if (typeof navigator !== 'undefined' && navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
    try {
      await navigator.share({
        title: `Invoice ${invoiceNumber} — Apex Realty`,
        text: customerName ? `Invoice ${invoiceNumber} for ${customerName}` : `Invoice ${invoiceNumber}`,
        files: [file],
      });
      return { status: 'shared' };
    } catch (err) {
      const name = (err as Error)?.name;
      if (name === 'AbortError') {
        throw err;
      }
      // iOS Safari expires user-gesture activation if PDF rendering took > ~1s.
      // Return the ready File so a single synchronous tap opens the native Share Sheet.
      if (name === 'NotAllowedError') {
        return { status: 'needs_tap', file };
      }
    }
  }

  // Fallback to direct download / preview
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { status: 'downloaded' };
}

export async function printInvoice(): Promise<void> {
  const pyApi = (
    window as unknown as {
      pywebview?: { api?: { print_page?: () => Promise<boolean> } };
    }
  ).pywebview?.api;
  if (pyApi?.print_page) {
    try {
      const ok = await pyApi.print_page();
      if (ok) return;
    } catch {
      // Fallback to browser window.print()
    }
  }
  window.print();
}
