// Builds self-contained HTML files that run straight from disk (file://), with no server.
// The entry module and three.js (vendored in vendor/three, same version the game loads) are
// bundled by esbuild into one classic script and inlined together with the CSS.
//
//   npm install            (once, gets esbuild)
//   npm run build:standalone
//
// Output: standalone-out/mechagame.html and standalone-out/anim-lab.html
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'standalone-out');

const pages = [
  { html: 'index.html', out: 'mechagame.html' },
  { html: 'anim-lab.html', out: 'anim-lab.html' },
];

async function bundle(entry) {
  const res = await build({
    entryPoints: [path.join(root, entry)],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: 'es2020',
    minify: false,
    legalComments: 'inline',
    alias: {
      'three': path.join(root, 'vendor/three/three.module.js'),
      'three/examples/jsm/utils/BufferGeometryUtils.js': path.join(root, 'vendor/three/addons/utils/BufferGeometryUtils.js'),
    },
    logLevel: 'warning',
  });
  return res.outputFiles[0].text;
}

async function buildPage({ html, out }) {
  let src = await readFile(path.join(root, html), 'utf8');
  // Drop the import map; nothing is imported at runtime any more.
  src = src.replace(/<script type="importmap">[\s\S]*?<\/script>\s*/, '');
  // Inline stylesheets.
  for (const m of [...src.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)]) {
    const css = await readFile(path.join(root, m[1]), 'utf8');
    src = src.replace(m[0], '<style>\n' + css + '\n</style>');
  }
  // Inline the bundled module.
  const mod = src.match(/<script type="module" src="([^"]+)"><\/script>/);
  if (!mod) throw new Error('No module script in ' + html);
  const js = await bundle(mod[1]);
  src = src.replace(mod[0], '<script>\n' + js.replace(/<\/script/gi, '<\\/script') + '\n</script>');
  // Cross links between the two pages point at the standalone copies.
  src = src.replace(/href="anim-lab\.html"/g, 'href="anim-lab.html"').replace(/href="index\.html"/g, 'href="mechagame.html"');
  await writeFile(path.join(outDir, out), src);
  console.log('wrote', path.relative(root, path.join(outDir, out)), (src.length / 1024).toFixed(0) + ' KB');
}

await mkdir(outDir, { recursive: true });
for (const p of pages) await buildPage(p);
