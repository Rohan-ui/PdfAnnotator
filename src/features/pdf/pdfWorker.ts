import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

let configured = false;

/**
 * Configure pdfjs-dist ESM worker once for Vite bundling.
 */
export function ensurePdfWorkerConfigured(): typeof pdfjsLib {
  if (!configured) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
    configured = true;
  }
  return pdfjsLib;
}

/**
 * Build DocumentInitParameters with local WASM/ICC/CMap/StandardFont URLs
 * so JPEG2000, JBIG2, CMYK ICC profiles, and CJK fonts decode reliably.
 */
export function buildPdfDocumentParams(data: Uint8Array) {
  const base = import.meta.env.BASE_URL.endsWith('/')
    ? import.meta.env.BASE_URL
    : `${import.meta.env.BASE_URL}/`;

  return {
    data,
    wasmUrl: `${base}pdfjs/wasm/`,
    iccUrl: `${base}pdfjs/iccs/`,
    cMapUrl: `${base}pdfjs/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${base}pdfjs/standard_fonts/`,
  };
}
