import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildWordnetPayload,
  parseDataLine,
  parseExceptionLines,
} from '../scripts/wordnetParser.mjs';

test('parseDataLine ignores header lines starting with whitespace', () => {
  assert.equal(
    parseDataLine('  1 This software and database is being provided to you', 'noun'),
    null,
  );
  assert.equal(parseDataLine('', 'noun'), null);
});

test('parseDataLine extracts words, pos, definition, and first quoted example', () => {
  const line =
    '00001740 03 n 02 entity 0 abstract_thing 0 001 @ 00001930 n 0000 | that which is perceived or known; "sample example"';
  const parsed = parseDataLine(line, 'noun');
  assert.deepEqual(parsed, {
    words: ['entity', 'abstract thing'],
    pos: 'noun',
    def: 'that which is perceived or known',
    ex: 'sample example',
  });
});

test('parseDataLine omits ex when gloss has no quoted example', () => {
  const line =
    '00002084 03 v 01 run 0 001 @ 00001000 v 0000 | move fast by using one\'s feet';
  const parsed = parseDataLine(line, 'verb');
  assert.deepEqual(parsed, {
    words: ['run'],
    pos: 'verb',
    def: "move fast by using one's feet",
  });
});

test('parseExceptionLines maps irregular inflections to base lemma', () => {
  const map = parseExceptionLines('mice mouse\nfeet foot\nran run\n');
  assert.deepEqual({ ...map }, {
    mice: 'mouse',
    feet: 'foot',
    ran: 'run',
  });
});

test('buildWordnetPayload handles Object.prototype headwords such as constructor', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wn-test-'));
  try {
    fs.writeFileSync(
      path.join(tmpDir, 'data.noun'),
      '00001740 03 n 01 constructor 0 000 | someone who contracts for and supervises construction\n',
    );
    const payload = buildWordnetPayload(tmpDir);
    assert.equal(Array.isArray(payload.entries.constructor), true);
    assert.equal(payload.entries.constructor[0].pos, 'noun');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
