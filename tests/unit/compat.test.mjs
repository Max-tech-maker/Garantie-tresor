import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';

// Ältere iPhones (vor iOS 16.4) kennen keine Lookbehind-Regeln: ein einziger Treffer
// würde die ganze App lahmlegen.
test('kein Regex-Lookbehind im App-Code', async () => {
  const dir = new URL('../../js/', import.meta.url);
  for (const f of await readdir(dir)) {
    const src = await readFile(new URL(f, dir), 'utf8');
    assert.ok(!/\(\?<[!=]/.test(src), `${f} enthält Lookbehind`);
  }
});
