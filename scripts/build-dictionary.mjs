import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { buildWordnetPayload } from './wordnetParser.mjs';

const require = createRequire(import.meta.url);
const wordnetDb = require('wordnet-db');

const outDir = path.resolve(process.cwd(), 'public/dictionary');
const outFile = path.join(outDir, 'wordnet-en.json.gz');

const payload = buildWordnetPayload(wordnetDb.path);
const json = JSON.stringify(payload);
const compressed = zlib.gzipSync(json, { level: 9 });

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(outFile, compressed);

const wordCount = Object.keys(payload.entries).length;
const mb = (compressed.byteLength / (1024 * 1024)).toFixed(2);
console.log(`Built ${outFile} (${wordCount} words, ${mb} MB gzip)`);

