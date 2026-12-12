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

test('buildWordnetPayload ranks senses using index files and preserves all parts of speech', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wn-rank-'));
  try {
    // Noun file has 7 senses in offset order, but index.noun ranks 00007000 first.
    const nounLines = [
      '00001000 03 n 01 study 0 000 | rare noun sense 1',
      '00002000 03 n 01 study 0 000 | rare noun sense 2',
      '00003000 03 n 01 study 0 000 | rare noun sense 3',
      '00004000 03 n 01 study 0 000 | rare noun sense 4',
      '00005000 03 n 01 study 0 000 | rare noun sense 5',
      '00006000 03 n 01 study 0 000 | rare noun sense 6',
      '00007000 03 n 01 study 0 000 | common noun sense',
    ].join('\n');
    const verbLines =
      '00008000 03 v 01 study 0 000 | consider in detail and subject to an analysis\n';

    fs.writeFileSync(path.join(tmpDir, 'data.noun'), `${nounLines}\n`);
    fs.writeFileSync(path.join(tmpDir, 'data.verb'), verbLines);
    fs.writeFileSync(
      path.join(tmpDir, 'index.noun'),
      'study n 7 1 @ 7 2 00007000 00001000 00002000 00003000 00004000 00005000 00006000\n',
    );
    fs.writeFileSync(
      path.join(tmpDir, 'index.verb'),
      'study v 1 1 @ 1 5 00008000\n',
    );

    const payload = buildWordnetPayload(tmpDir);
    const senses = payload.entries.study;
    assert.ok(senses);
    assert.equal(senses.some((s) => s.pos === 'verb'), true);
    assert.equal(senses.some((s) => s.pos === 'noun'), true);
    // Verb has higher tagsense_cnt (5 vs 2), so verb appears first; noun puts 00007000 first.
    assert.equal(senses[0].pos, 'verb');
    const firstNoun = senses.find((s) => s.pos === 'noun');
    assert.equal(firstNoun?.def, 'common noun sense');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
