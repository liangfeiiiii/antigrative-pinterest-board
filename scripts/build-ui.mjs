import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const result = await esbuild.build({
  entryPoints: [path.join(ROOT, 'src', 'ui', 'app.js')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2022'],
  write: false,
});

const jsCode = result.outputFiles[0].text;
const template = await fs.readFile(path.join(ROOT, 'src', 'ui', 'template.html'), 'utf8');
const safeScript = `<script>${jsCode.replace(/<\/script>/gi, '<\\/script>')}</script>`;
const html = template.replace('<!--__APP_SCRIPT__-->', () => safeScript);

await fs.mkdir(path.join(ROOT, 'dist'), { recursive: true });
const outPath = path.join(ROOT, 'dist', 'app.html');
await fs.writeFile(outPath, html, 'utf8');

console.log(`Built ${outPath} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);
