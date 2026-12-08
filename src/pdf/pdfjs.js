import * as pdfjsLib from '../../vendor/pdfjs/pdf.min.mjs';

const base = new URL('../../vendor/pdfjs/', import.meta.url);
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', base).href;

const COMMON = {
  cMapUrl: new URL('cmaps/', base).href,
  cMapPacked: true,
  standardFontDataUrl: new URL('standard_fonts/', base).href,
  wasmUrl: new URL('wasm/', base).href,
  iccsUrl: new URL('iccs/', base).href,
  enableXfa: true,
};

export { pdfjsLib };

export async function openPdfJsDocument(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const task = pdfjsLib.getDocument({ data: data.slice(0), ...COMMON });
  const doc = await task.promise;
  return doc;
}

export const A4 = { width: 595.28, height: 841.89 };
