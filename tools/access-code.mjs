// A new code for the level select: node tools/access-code.mjs "THE NEW CODE"
// Only its hash goes into src/core/LevelAccess.ts. Don't write the code itself down in the repo: it's public.
import fs from 'node:fs';
const FILE = new URL('../src/core/LevelAccess.ts', import.meta.url);
const plain = (process.argv[2] ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
if (plain.length < 10) {
  console.error('Give it a code of at least 10 letters and numbers.');
  process.exit(1);
}
const src = fs.readFileSync(FILE, 'utf8');
const salt = /const SALT = '([^']+)'/.exec(src)[1];
const iterations = Number(/const ROUNDS = ([\d_]+)/.exec(src)[1].replaceAll('_', ''));
const { subtle } = globalThis.crypto;
const bytes = (s) => new TextEncoder().encode(s);
const hex = (b) => Buffer.from(b).toString('hex');
const key = hex(await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(salt), iterations }, await subtle.importKey('raw', bytes(plain), 'PBKDF2', false, ['deriveBits']), 256));
const check = hex(await subtle.digest('SHA-256', bytes(key)));
fs.writeFileSync(FILE, src.replace(/const CHECK = '[^']*'/, () => `const CHECK = '${check}'`));
console.log('New code set. Everyone has to type it in once.');
