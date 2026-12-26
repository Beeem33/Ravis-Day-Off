// The game to download: `npm install` in here once, then `npm run build`.
// Out comes desktop/out/RavisDayOff-win32-x64 (for Steam) and the same zipped (for itch.io).
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packager } from '@electron/packager';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const game = join(here, 'game');
const out = join(here, 'out');
const node = (script, ...args) => execFileSync(process.execPath, [join(root, 'node_modules', script), ...args], { cwd: root, stdio: 'inherit' });

node('typescript/bin/tsc', '--noEmit');
node('vite/bin/vite.js', 'build', '--outDir', game, '--emptyOutDir', '--logLevel', 'warn');

const [dir] = await packager({
  dir: here,
  out,
  overwrite: true,
  name: 'RavisDayOff',
  executableName: "Ravi's Day Off",
  platform: 'win32',
  arch: 'x64',
  asar: true,
  icon: join(here, 'icon.ico'),
  extraResource: [game],
  ignore: [/^\/out/, /^\/game/, /^\/build\.mjs$/, /^\/package-lock\.json$/, /^\/README/],
  appCopyright: 'Incompatible Studio',
  win32metadata: { CompanyName: 'Incompatible Studio', FileDescription: "Ravi's Day Off", ProductName: "Ravi's Day Off" }
});
// The words of the browser it's in, in every language there is: nobody sees them
for (const f of readdirSync(join(dir, 'locales'))) if (f !== 'en-US.pak') rmSync(join(dir, 'locales', f));

const zip = join(out, 'RavisDayOff-windows.zip');
if (existsSync(zip)) rmSync(zip);
execFileSync(join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'tar.exe'), ['-a', '-cf', zip, '-C', out, 'RavisDayOff-win32-x64'], { stdio: 'inherit' });
console.log('\n' + dir + '\n' + zip);
