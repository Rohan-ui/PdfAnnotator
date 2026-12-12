import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getPendingAnchorKey,
  isSamePendingAnchor,
  isSelectionUiEventTarget,
} from '../src/features/annotations/selectionUtils.ts';
import type { PendingSelectionAnchor } from '../src/features/annotations/SelectionActionBar.tsx';

function makeAnchor(quote = 'serendipity', charStart = 10): PendingSelectionAnchor {
  return {
    textAnchor: {
      page: 1,
      itemIndex: 2,
      charStart,
      charEnd: charStart + quote.length,
      quote,
      prefix: 'before ',
      suffix: ' after',
    },
    rects: [{ x: 10, y: 20, w: 50, h: 12 }],
  };
}

test('getPendingAnchorKey returns identical key for distinct objects with same selection', () => {
  const first = makeAnchor('serendipity', 10);
  const second = makeAnchor('serendipity', 10);
  assert.notEqual(first, second);
  assert.equal(getPendingAnchorKey(first), getPendingAnchorKey(second));
  assert.equal(getPendingAnchorKey(null), null);
});

test('isSamePendingAnchor distinguishes same vs changed selection', () => {
  const a = makeAnchor('serendipity', 10);
  const b = makeAnchor('serendipity', 10);
  const c = makeAnchor('ephemeral', 10);
  const d = makeAnchor('serendipity', 25);

  assert.equal(isSamePendingAnchor(a, b), true);
  assert.equal(isSamePendingAnchor(a, c), false);
  assert.equal(isSamePendingAnchor(a, d), false);
  assert.equal(isSamePendingAnchor(null, null), true);
  assert.equal(isSamePendingAnchor(a, null), false);
});

test('isSelectionUiEventTarget detects events inside selection UI safely', () => {
  assert.equal(isSelectionUiEventTarget(null), false);
  assert.equal(isSelectionUiEventTarget({}), false);
  assert.equal(
    isSelectionUiEventTarget({ closest: () => null }),
    false,
  );
  assert.equal(
    isSelectionUiEventTarget({
      closest: (selector: string) =>
        selector === '[data-selection-ui]' ? {} : null,
    }),
    true,
  );
});

