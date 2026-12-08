import { hexToRgba, hueToHsla } from '../../../lib/hash';
import type { CollaboratorLayer } from '../../../types/collaborator';
import type { DocumentModel } from '../../../types/document';
import { getLayerCssHighlightName } from '../../annotations/layers';
import { anchorToReflowRanges, type ReflowDomMap } from '../anchors/reflowMap';

const STYLE_ELEMENT_ID = 'reflow-layer-highlight-styles';

export function supportsCssCustomHighlights(): boolean {
  return typeof CSS !== 'undefined' && 'highlights' in CSS;
}

function getBucketCssName(authorId: string, color?: string): string {
  const base = getLayerCssHighlightName(authorId);
  if (!color) {
    return base;
  }
  const safeColor = color.replace(/[^a-zA-Z0-9]/g, '');
  return `${base}-${safeColor}`;
}

/**
 * Ensure dynamic ::highlight(...) rules exist for each layer/color bucket.
 */
export function syncLayerHighlightStyles(
  buckets: Array<{ cssName: string; backgroundColor: string }>,
): void {
  let styleEl = document.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = STYLE_ELEMENT_ID;
    document.head.appendChild(styleEl);
  }

  styleEl.textContent = buckets
    .map(
      ({ cssName, backgroundColor }) =>
        `::highlight(${cssName}) { background-color: ${backgroundColor}; color: inherit; }`,
    )
    .join('\n');
}

/**
 * Register visible collaborator highlights in CSS.highlights without DOM mutation.
 * Returns IDs of visible annotations that could not be mapped into the reflow DOM.
 */
export function applyReflowHighlights(params: {
  model: DocumentModel;
  reflowMap: ReflowDomMap;
  layers: CollaboratorLayer[];
}): Set<string> {
  const { model, reflowMap, layers } = params;
  const strandedIds = new Set<string>();

  if (supportsCssCustomHighlights()) {
    CSS.highlights.clear();
  }

  const buckets = new Map<string, { backgroundColor: string; ranges: Range[] }>();

  for (const layer of layers) {
    if (!layer.visible) {
      continue;
    }

    for (const ann of layer.annotations) {
      const ranges = anchorToReflowRanges(model, reflowMap, ann.textAnchor);
      if (ranges.length === 0) {
        strandedIds.add(ann.id);
        continue;
      }

      const cssName = getBucketCssName(layer.authorId, ann.color);
      const existing = buckets.get(cssName);
      if (existing) {
        existing.ranges.push(...ranges);
      } else {
        buckets.set(cssName, {
          backgroundColor: ann.color
            ? hexToRgba(ann.color, 0.35)
            : hueToHsla(layer.hue, 0.35),
          ranges: [...ranges],
        });
      }
    }
  }

  if (supportsCssCustomHighlights()) {
    const styleSpecs: Array<{ cssName: string; backgroundColor: string }> = [];
    for (const [cssName, bucket] of buckets.entries()) {
      styleSpecs.push({ cssName, backgroundColor: bucket.backgroundColor });
      if (bucket.ranges.length > 0) {
        CSS.highlights.set(cssName, new Highlight(...bucket.ranges));
      }
    }
    syncLayerHighlightStyles(styleSpecs);
  }

  return strandedIds;
}

export function clearReflowHighlights(): void {
  if (supportsCssCustomHighlights()) {
    CSS.highlights.clear();
  }
}
