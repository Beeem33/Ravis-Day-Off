/**
 * Packs the character preview into one page that opens on its own:
 *   node tools/character-preview/build.mjs <folder> [out.html]
 * <folder> holds man_enemy.jpg and man_coworker.jpg: the JSON each man bakes down
 * to (see pack.ts), posted through the dev server's /__shot, which names all it's
 * given .jpg. None of this is part of the game.
 */
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const from = process.argv[2] ?? '.shots', out = process.argv[3] ?? 'character-preview.html';
const js = await build({ entryPoints: [join(here, 'viewer.ts')], bundle: true, minify: true, format: 'iife', target: 'es2020', write: false });
const men = ['enemy', 'coworker'].map((w) => `${w}:${readFileSync(join(from, `man_${w}.jpg`), 'utf8')}`).join(',');
const page = readFileSync(join(here, 'page.html'), 'utf8').replace('/*DATA*/', () => `const MEN={${men}};`).replace('/*CODE*/', () => js.outputFiles[0].text.replace(/<\/script/g, '<\\/script'));
writeFileSync(out, page);
console.log(out, (page.length / 1e6).toFixed(1) + ' MB');
