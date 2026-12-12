import type { PendingSelectionAnchor } from './SelectionActionBar.tsx';

/**
 * Stable identity string for a selection anchor, independent of object identity.
 */
export function getPendingAnchorKey(
  anchor: PendingSelectionAnchor | null,
): string | null {
  if (!anchor) {
    return null;
  }
  const { page, itemIndex, charStart, charEnd, quote } = anchor.textAnchor;
  return `${page}:${itemIndex}:${charStart}:${charEnd}:${quote}`;
}

export function isSamePendingAnchor(
  a: PendingSelectionAnchor | null,
  b: PendingSelectionAnchor | null,
): boolean {
  if (a === b) {
    return true;
  }
  return getPendingAnchorKey(a) === getPendingAnchorKey(b);
}

/**
 * Detect pointer/touch events originating inside SelectionActionBar / DictionaryCard
 * so clicking toolbar controls never triggers a spurious selection re-capture.
 */
export function isSelectionUiEventTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') {
    return false;
  }
  const maybeElement = target as { closest?: (selector: string) => unknown };
  if (typeof maybeElement.closest !== 'function') {
    return false;
  }
  return Boolean(maybeElement.closest('[data-selection-ui]'));
}

