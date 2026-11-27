// Copia o app web (../dist) para www/, compila a ponte nativa e a carrega antes do app.
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');
const root = path.resolve(__dirname, '..');
const src = path.join(root, '../dist');
const www = path.join(root, 'www');
if (!fs.existsSync(path.join(src, 'index.html'))) {
  console.error('dist/ não encontrado: rode "npm run build" na pasta principal.');
  process.exit(1);
}
fs.rmSync(www, { recursive: true, force: true });
fs.cpSync(src, www, { recursive: true });
esbuild.buildSync({ entryPoints: [path.join(root, 'src/bridge.ts')], bundle: true, format: 'iife', target: 'es2020', outfile: path.join(www, 'bridge.js'), legalComments: 'none', minify: true });
const idx = path.join(www, 'index.html');
let html = fs.readFileSync(idx, 'utf8');
// Script clássico antes do módulo do app: a ponte já existe quando o app inicia.
html = html.replace('<head>', '<head>\n    <script src="./bridge.js"></script>');
html = html.replace('<meta name="viewport" content="width=device-width, initial-scale=1.0" />', '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />');
fs.writeFileSync(idx, html);
console.log('www/ preparado com a ponte nativa.');
