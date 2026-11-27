// Copia o app web compilado (../dist) para app/web.
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const src = path.join(root, '../dist');
const dst = path.join(root, 'app/web');
if (!fs.existsSync(path.join(src, 'index.html'))) {
  console.error('dist/ não encontrado: rode "npm run build" na pasta principal.');
  process.exit(1);
}
fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, { recursive: true });
console.log('App web copiado para', dst);
