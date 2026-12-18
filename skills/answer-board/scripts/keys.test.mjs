// Where keys are kept. On Windows with the real Credential Manager, under a name only this test uses; anywhere else with a
// stand-in for the Keychain's own tool, so the person's Keychain is never touched.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const WIN = process.platform === 'win32', dir = mkdtempSync(path.join(os.tmpdir(), 'keys ')), kept = path.join(dir, 'kept'), args = path.join(dir, 'args');
if (!WIN) {
  process.env.GRIND_SECURITY = path.join(dir, 'security');
  writeFileSync(process.env.GRIND_SECURITY, `#!/bin/sh
echo "$@" >> "${args}"
case "$1" in
  -i) sed -n 's/.*-w "\\(.*\\)"$/\\1/p' > "${kept}" ;;
  find-generic-password) [ -f "${kept}" ] && cat "${kept}" || exit 44 ;;
  delete-generic-password) rm -f "${kept}" ;;
esac
`, { mode: 0o755 });
}
const { keyStore } = await import('./keys.mjs');
const name = `Grind checks only ${process.pid} (safe to delete)`, good = (k) => /^test-[A-Za-z0-9_-]{8,}$/.test(k), at = Date.now();
const store = keyStore(name, 'grind', good), key = `test-${'aB3_-'.repeat(20)}`, other = 'test-another_one';
try {
  assert.equal(store.read(), '', 'nothing is kept yet');
  assert.equal(store.write('not a key'), false, 'a text that is no key is refused'); assert.equal(store.write(`test-12345678" -T "`), false, 'and one that could end the line early'); assert.equal(store.read(), '');
  assert.equal(store.write(key), true); assert.equal(store.read(), key, 'it comes back as it went in');
  assert.equal(store.write(other), true); assert.equal(store.read(), other, 'a new key takes the old one\'s place');
  assert.equal(keyStore(name, 'grind', () => false).read(), '', 'what is kept but does not look like this kind of key is not handed out');
  if (WIN) assert.equal(keyStore(`${name} 2`, 'grind', good).read(), '', 'another name is another key');
  assert.equal(store.drop(), true); assert.equal(store.read(), ''); assert.equal(store.drop(), true, 'removing it again does no harm');
  if (!WIN) { const said = readFileSync(args, 'utf8'); assert.ok(!said.includes(key) && !said.includes(other), 'no key is ever on a command line'); assert.ok(!existsSync(kept)); }
} finally { store.drop(); rmSync(dir, { recursive: true, force: true }); }
console.log(`keys: ok on ${process.platform} (${Date.now() - at} ms)`);
