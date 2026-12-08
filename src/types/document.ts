export type TextDirection = 'ltr' | 'rtl' | 'ttb' | 'btt';

export interface TextBBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Single ordered text span extracted from pdfjs getTextContent().
 */
export interface TextItem {
  /** 1-based page number. */
  page: number;
  /** Index within DocumentModel.pages[page - 1]. */
  itemIndex: number;
  /** Normalized text string for this item. */
  str: string;
  /** Bounding box in top-left PDF user space (scale 1). */
  bbox: TextBBox;
  /** Font name reported by pdfjs. */
  font: string;
  /** Writing direction reported by pdfjs. */
  dir: TextDirection;
  /** Inclusive start offset in DocumentModel.fullText. */
  charStart: number;
  /** Exclusive end offset in DocumentModel.fullText. */
  charEnd: number;
  /** True when detected as repeated page header/footer; excluded from reflow body. */
  isHeaderFooter?: boolean;
}

export interface PageMetrics {
  page: number;
  width: number;
  height: number;
}

/**
 * Single canonical document representation built once per PDF.
 * Both PageView and ReflowView derive from this model.
 */
export interface DocumentModel {
  pdfId: string;
  numPages: number;
  /** Ordered TextItems per page (0-indexed: pages[page - 1]). */
  pages: TextItem[][];
  /** Normalized full document text across all pages in reading order. */
  fullText: string;
  /** Starting character offset of each page within fullText (0-indexed). */
  pageOffsets: number[];
  /** Physical page sizes in PDF points. */
  pageMetrics: PageMetrics[];
  /** True when getTextContent() produced virtually no extractable text (scanned PDF). */
  isScanned: boolean;
}
