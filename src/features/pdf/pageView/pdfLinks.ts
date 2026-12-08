import type { PDFDocumentProxy, PDFPageProxy, PageViewport } from 'pdfjs-dist';

export interface PdfLinkTarget {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
  dest?: string | unknown[];
  url?: string;
}

export interface PdfOutlineItem {
  title: string;
  dest: string | unknown[] | null;
  url: string | null;
  items: PdfOutlineItem[];
}

interface RawPdfAnnotation {
  id?: string;
  subtype?: string;
  rect?: number[];
  dest?: string | unknown[];
  url?: string;
}

/**
 * Extract clickable internal/external Link annotations on a PDF page
 * and convert their PDF user-space rects to current viewport coordinates.
 */
export async function extractPageLinks(
  page: PDFPageProxy,
  viewport: PageViewport,
): Promise<PdfLinkTarget[]> {
  const rawAnnotations = (await page.getAnnotations({
    intent: 'display',
  })) as RawPdfAnnotation[];

  const links: PdfLinkTarget[] = [];

  for (let i = 0; i < rawAnnotations.length; i += 1) {
    const annot = rawAnnotations[i];
    if (annot.subtype !== 'Link' || !Array.isArray(annot.rect) || annot.rect.length < 4) {
      continue;
    }
    if (!annot.dest && !annot.url) {
      continue;
    }

    const [x1, y1, x2, y2] = annot.rect;
    const p1 = viewport.convertToViewportPoint(x1, y1) as [number, number];
    const p2 = viewport.convertToViewportPoint(x2, y2) as [number, number];

    const left = Math.min(p1[0], p2[0]);
    const top = Math.min(p1[1], p2[1]);
    const width = Math.abs(p2[0] - p1[0]);
    const height = Math.abs(p2[1] - p1[1]);

    if (width < 2 || height < 2) {
      continue;
    }

    links.push({
      id: annot.id ?? `link-${i}`,
      left,
      top,
      width,
      height,
      dest: annot.dest,
      url: annot.url,
    });
  }

  return links;
}

/**
 * Resolve a PDF destination (named string or explicit array) into a 1-based page number.
 */
export async function resolveDestinationPage(
  pdfDoc: PDFDocumentProxy,
  dest: string | unknown[] | null | undefined,
): Promise<number | null> {
  if (!dest) {
    return null;
  }

  try {
    const destArray =
      typeof dest === 'string' ? await pdfDoc.getDestination(dest) : dest;
    if (!Array.isArray(destArray) || destArray.length === 0) {
      return null;
    }

    const ref = destArray[0];
    if (typeof ref === 'number' && Number.isFinite(ref)) {
      return ref + 1;
    }
    if (ref && typeof ref === 'object') {
      const pageIndex = await pdfDoc.getPageIndex(
        ref as Parameters<PDFDocumentProxy['getPageIndex']>[0],
      );
      return pageIndex + 1;
    }
  } catch {
    return null;
  }

  return null;
}

export async function loadPdfOutline(
  pdfDoc: PDFDocumentProxy,
): Promise<PdfOutlineItem[]> {
  try {
    const raw = await pdfDoc.getOutline();
    if (!Array.isArray(raw)) {
      return [];
    }
    return mapOutlineNodes(raw);
  } catch {
    return [];
  }
}

function mapOutlineNodes(
  nodes: Array<{
    title: string;
    dest: string | Array<unknown> | null;
    url: string | null;
    items: Array<any>;
  }>,
): PdfOutlineItem[] {
  return nodes.map((node) => ({
    title: node.title,
    dest: node.dest,
    url: node.url,
    items: Array.isArray(node.items) ? mapOutlineNodes(node.items) : [],
  }));
}

