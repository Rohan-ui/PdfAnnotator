import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateLemmaCandidates,
  normalizeLookupWord,
} from '../src/features/dictionary/lemmatizer.ts';

test('normalizeLookupWord strips quotes and punctuation and lowercases single words', () => {
  assert.equal(normalizeLookupWord('  “Serendipity,”  '), 'serendipity');
  assert.equal(normalizeLookupWord('(ephemeral).'), 'ephemeral');
  assert.equal(normalizeLookupWord("don't"), "don't");
  assert.equal(normalizeLookupWord('well-known'), 'well-known');
  assert.equal(normalizeLookupWord("reader's"), 'reader');
});

test('normalizeLookupWord returns null for multi-word, numeric, or symbol selections', () => {
  assert.equal(normalizeLookupWord('hello world'), null);
  assert.equal(normalizeLookupWord('12345'), null);
  assert.equal(normalizeLookupWord('---'), null);
  assert.equal(normalizeLookupWord('   '), null);
});

test('generateLemmaCandidates resolves irregular exceptions before suffix rules', () => {
  const candidates = generateLemmaCandidates('mice', { mice: 'mouse' });
  assert.equal(candidates[0], 'mice');
  assert.equal(candidates[1], 'mouse');
});

test('generateLemmaCandidates generates regular English inflection lemmas', () => {
  assert.equal(generateLemmaCandidates('studies', {}).includes('study'), true);
  const running = generateLemmaCandidates('running', {});
  assert.equal(running.includes('run'), true);
  assert.equal(running.includes('runn'), true);

  const walked = generateLemmaCandidates('walked', {});
  assert.equal(walked.includes('walk'), true);
  assert.equal(walked.includes('walke'), true);

  assert.equal(generateLemmaCandidates('boxes', {}).includes('box'), true);
  assert.equal(generateLemmaCandidates('quickly', {}).includes('quick'), true);
  assert.equal(generateLemmaCandidates('faster', {}).includes('fast'), true);
  assert.equal(generateLemmaCandidates('fastest', {}).includes('fast'), true);
});

test('generateLemmaCandidates prioritizes silent-e base for undoubled CVC/CV stems', () => {
  assert.equal(generateLemmaCandidates('hoped', {})[1], 'hope');
  assert.equal(generateLemmaCandidates('hoping', {})[1], 'hope');
  assert.equal(generateLemmaCandidates('cared', {})[1], 'care');
  assert.equal(generateLemmaCandidates('lived', {})[1], 'live');
  assert.equal(generateLemmaCandidates('finest', {})[1], 'fine');
  assert.equal(generateLemmaCandidates('rued', {})[1], 'rue');

  const hopped = generateLemmaCandidates('hopped', {});
  assert.equal(hopped.includes('hop'), true);
  assert.equal(hopped.includes('hope'), false);
  const walked = generateLemmaCandidates('walked', {});
  assert.equal(walked.indexOf('walk') < walked.indexOf('walke'), true);
  const boxed = generateLemmaCandidates('boxed', {});
  assert.equal(boxed.indexOf('box') < boxed.indexOf('boxe'), true);
});

