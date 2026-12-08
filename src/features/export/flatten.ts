import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { hexToRgbUnit, hueToRgb } from '../../lib/hash';
import type { Annotation } from '../../types/annotation';
import type { CollaboratorLayer } from '../../types/collaborator';

export type ExportAuthorsOption = 'all' | string[];

export interface FlattenOptions {
  authors: ExportAuthorsOption;
}

/**
 * Flatten selected authors' annotations into a NEW shareable PDF Blob.
 * Never overwrites the original PDF.
 */
export async function flatten(
  pdfBytes: ArrayBuffer,
  annotations: Array<{ annotation: Annotation; hue: number; authorEmail: string }>,
): Promise<Blob>;
export async function flatten(
  pdfBytes: ArrayBuffer,
  layers: CollaboratorLayer[],
  options: FlattenOptions,
): Promise<Blob>;
export async function flatten(
  pdfBytes: ArrayBuffer,
  layersOrAnnotations:
    | CollaboratorLayer[]
    | Array<{ annotation: Annotation; hue: number; authorEmail: string }>,
  options?: FlattenOptions,
): Promise<Blob> {
  const pdfDoc = await PDFDocument.load(pdfBytes);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const pages = pdfDoc.getPages();

  const items: Array<{ annotation: Annotation; hue: number; authorEmail: string }> =
    [];

  if (options) {
    const layers = layersOrAnnotations as CollaboratorLayer[];
    for (const layer of layers) {
      if (
        options.authors !== 'all' &&
        !options.authors.includes(layer.authorId)
      ) {
        continue;
      }
      for (const annotation of layer.annotations) {
        items.push({
          annotation,
          hue: layer.hue,
          authorEmail: layer.authorEmail,
        });
      }
    }
  } else {
    items.push(
      ...(layersOrAnnotations as Array<{
        annotation: Annotation;
        hue: number;
        authorEmail: string;
      }>),
    );
  }

  for (const { annotation, hue, authorEmail } of items) {
    const page = pages[annotation.textAnchor.page - 1];
    if (!page) {
      continue;
    }

    const pageHeight = page.getHeight();
    const customRgb = annotation.color ? hexToRgbUnit(annotation.color) : null;
    const { r, g, b } = customRgb ?? hueToRgb(hue);
    const color = rgb(r, g, b);

    for (const rect of annotation.rects) {
      const pdfY = pageHeight - (rect.y + rect.h);
      page.drawRectangle({
        x: rect.x,
        y: pdfY,
        width: rect.w,
        height: rect.h,
        color,
        opacity: 0.35,
      });
    }

    const commentText = annotation.comment?.trim();
    const anchorRect = annotation.rects[0];
    if (commentText && anchorRect) {
      const label = `${authorEmail.split('@')[0]}: ${commentText}`.slice(0, 88);
      const noteY = Math.max(12, pageHeight - anchorRect.y + 4);
      const textWidth = font.widthOfTextAtSize(label, 8);
      const boxX = Math.max(
        8,
        Math.min(anchorRect.x, page.getWidth() - textWidth - 16),
      );

      page.drawRectangle({
        x: boxX,
        y: noteY - 2,
        width: textWidth + 10,
        height: 12,
        color: rgb(1, 0.99, 0.9),
        borderColor: color,
        borderWidth: 0.9,
        opacity: 0.95,
      });
      page.drawText(label, {
        x: boxX + 5,
        y: noteY + 1,
        size: 8,
        font,
        color: rgb(0.15, 0.16, 0.2),
      });
    }
  }

  const flattenedBytes = await pdfDoc.save();
  return new Blob([new Uint8Array(flattenedBytes)], { type: 'application/pdf' });
}

