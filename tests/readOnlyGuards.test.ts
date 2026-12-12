import test from 'node:test';
import assert from 'node:assert/strict';
import { getSelectionBarPermissions } from '../src/features/dictionary/lemmatizer.ts';

test('read-only single-word selection hides edit actions and allows lookup', () => {
  assert.deepEqual(getSelectionBarPermissions(false, 'ephemeral'), {
    showEditActions: false,
    lookupWord: 'ephemeral',
  });
});

test('read-only multi-word selection hides edit actions and omits lookup', () => {
  assert.deepEqual(getSelectionBarPermissions(false, 'hello world'), {
    showEditActions: false,
    lookupWord: null,
  });
});

test('editable single-word selection enables edit actions and lookup', () => {
  assert.deepEqual(getSelectionBarPermissions(true, 'ephemeral'), {
    showEditActions: true,
    lookupWord: 'ephemeral',
  });
});

