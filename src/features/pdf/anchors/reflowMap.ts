import type { TextAnchor } from '../../../types/annotation';
import type { DocumentModel } from '../../../types/document';
import { resolveAnchorOffsets } from './textAnchorToRects';

export interface ReflowDomEntry {
  page: number;
  itemIndex: number;
  charStart: number;
  charEnd: number;
  node: Text;
}

/**
 * In-memory map linking DocumentModel (page, itemIndex, charStart..charEnd)
 * to rendered DOM Text nodes in ReflowView.
 */
export interface ReflowDomMap {
  entries: ReflowDomEntry[];
  /** Lookup key: `${page}:${itemIndex}` */
  byItemKey: Map<string, ReflowDomEntry>;
  nodeToEntry: WeakMap<Text, ReflowDomEntry>;
}

export function buildReflowDomMap(articleEl: HTMLElement): ReflowDomMap {
  const entries: ReflowDomEntry[] = [];
  const byItemKey = new Map<string, ReflowDomEntry>();
  const nodeToEntry = new WeakMap<Text, ReflowDomEntry>();

  const walker = document.createTreeWalker(articleEl, NodeFilter.SHOW_TEXT);
  for (let current = walker.nextNode(); current !== null; current = walker.nextNode()) {
    const parent = current.parentElement;
    if (!parent) {
      continue;
    }
    const charStartAttr = parent.dataset.charStart;
    const charEndAttr = parent.dataset.charEnd;
    if (charStartAttr === undefined || charEndAttr === undefined) {
      continue;
    }

    const page = Number(parent.dataset.page ?? 0);
    const itemIndex = Number(parent.dataset.itemIndex ?? -1);
    const charStart = Number(charStartAttr);
    const charEnd = Number(charEndAttr);
    if (!Number.isFinite(charStart) || !Number.isFinite(charEnd)) {
      continue;
    }

    const entry: ReflowDomEntry = {
      page,
      itemIndex,
      charStart,
      charEnd,
      node: current as Text,
    };

    entries.push(entry);
    nodeToEntry.set(current as Text, entry);
    if (page > 0 && itemIndex >= 0) {
      byItemKey.set(`${page}:${itemIndex}`, entry);
    }
  }

  return { entries, byItemKey, nodeToEntry };
}

/**
 * Map a TextAnchor to DOM Range objects inside ReflowView without mutating the DOM.
 * Returns empty array if the anchored text is not present in ReflowView (e.g. header/footer).
 */
export function anchorToReflowRanges(
  model: DocumentModel,
  reflowMap: ReflowDomMap,
  anchor: TextAnchor,
): Range[] {
  const resolved = resolveAnchorOffsets(model, anchor);
  if (!resolved) {
    return [];
  }

  const ranges: Range[] = [];
  for (const entry of reflowMap.entries) {
    if (entry.charEnd <= resolved.start || entry.charStart >= resolved.end) {
      continue;
    }
    const localStart = Math.max(0, resolved.start - entry.charStart);
    const localEnd = Math.min(entry.node.length, resolved.end - entry.charStart);
    if (localEnd > localStart) {
      const range = new Range();
      range.setStart(entry.node, localStart);
      range.setEnd(entry.node, localEnd);
      ranges.push(range);
    }
  }

  return ranges;
}

/**
 * Resolve a browser Range selected inside ReflowView back to DocumentModel offsets.
 */
export function reflowRangeToDocOffsets(
  reflowMap: ReflowDomMap,
  range: Range,
): { charStart: number; charEnd: number } | null {
  const start = resolvePoint(reflowMap, range.startContainer, range.startOffset);
  const end = resolvePoint(reflowMap, range.endContainer, range.endOffset);
  if (start === null || end === null || end <= start) {
    return null;
  }
  return { charStart: start, charEnd: end };
}

function resolvePoint(
  reflowMap: ReflowDomMap,
  container: Node,
  offset: number,
): number | null {
  if (container.nodeType === Node.TEXT_NODE) {
    const entry = reflowMap.nodeToEntry.get(container as Text);
    if (entry) {
      return entry.charStart + offset;
    }
  }
  const el = container instanceof Element ? container : container.parentElement;
  const span = el?.closest<HTMLElement>('[data-char-start]');
  if (!span) {
    return null;
  }
  const baseStart = Number(span.dataset.charStart);
  return Number.isFinite(baseStart) ? baseStart + offset : null;
}

