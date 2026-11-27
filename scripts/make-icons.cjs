/**
 * Gera os ícones do app a partir de build/icon.svg:
 * build/icon.png (1024), build/icon.ico (16–256, Windows), public/icon-512.png e public/icon-192.png.
 * Uso: node scripts/make-icons.cjs   (precisa do Playwright/Chromium só nesta etapa de desenvolvimento)
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const svg = fs.readFileSync(path.join(root, 'build/icon.svg'), 'utf8');

async function render(page, size) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}

function ico(pngs) {
  // ICO com imagens PNG embutidas (formato aceito pelo Windows Vista+).
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const dir = Buffer.alloc(16 * pngs.length);
  let offset = 6 + dir.length;
  pngs.forEach(({ size, buf }, i) => {
    const o = i * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, o);
    dir.writeUInt8(size >= 256 ? 0 : size, o + 1);
    dir.writeUInt8(0, o + 2);
    dir.writeUInt8(0, o + 3);
    dir.writeUInt16LE(1, o + 4);
    dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(buf.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += buf.length;
  });
  return Buffer.concat([header, dir, ...pngs.map((p) => p.buf)]);
}

(async () => {
  const b = await chromium.launch();
  const page = await b.newPage();
  fs.writeFileSync(path.join(root, 'build/icon.png'), await render(page, 1024));
  fs.writeFileSync(path.join(root, 'public/icon-512.png'), await render(page, 512));
  fs.writeFileSync(path.join(root, 'public/icon-192.png'), await render(page, 192));
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const pngs = [];
  for (const s of sizes) pngs.push({ size: s, buf: await render(page, s) });
  fs.writeFileSync(path.join(root, 'build/icon.ico'), ico(pngs));
  await b.close();
  console.log('Ícones gerados.');
})();
