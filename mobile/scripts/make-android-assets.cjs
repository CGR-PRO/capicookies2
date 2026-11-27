/** Gera ícones (incl. adaptativo) e telas de abertura do Android a partir de ../build/*.svg. */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const res = path.join(root, 'android/app/src/main/res');
const icon = fs.readFileSync(path.join(root, '../build/icon.svg'), 'utf8');
const fg = fs.readFileSync(path.join(root, '../build/icon-foreground.svg'), 'utf8');
const sized = (svg, w, h) => svg.replace('<svg ', `<svg width="${w}" height="${h}" `);
async function shot(page, html, w, h, transparent = true) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<html><body style="margin:0;${transparent ? 'background:transparent' : ''}">${html}</body></html>`);
  return page.screenshot({ omitBackground: transparent, clip: { x: 0, y: 0, width: w, height: h } });
}
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [d, k] of Object.entries(dens)) {
    const dir = path.join(res, `mipmap-${d}`);
    const s = Math.round(48 * k);
    const a = Math.round(108 * k);
    fs.writeFileSync(path.join(dir, 'ic_launcher.png'), await shot(p, sized(icon, s, s), s, s));
    fs.writeFileSync(path.join(dir, 'ic_launcher_round.png'), await shot(p, `<div style="width:${s}px;height:${s}px;border-radius:50%;overflow:hidden;background:linear-gradient(135deg,#8fc0f0,#3d7fc4 55%,#1f4f86)">${sized(fg, s, s)}</div>`, s, s));
    fs.writeFileSync(path.join(dir, 'ic_launcher_foreground.png'), await shot(p, sized(fg, a, a), a, a));
  }
  // Telas de abertura (fundo azul sereno + ícone)
  const splash = (w, h) => `<div style="width:${w}px;height:${h}px;display:grid;place-items:center;background:linear-gradient(160deg,#c9dcf0,#e9f1fa)">${sized(icon, Math.round(Math.min(w, h) * 0.32), Math.round(Math.min(w, h) * 0.32))}</div>`;
  const port = { mdpi: [320, 480], hdpi: [480, 800], xhdpi: [720, 1280], xxhdpi: [960, 1600], xxxhdpi: [1280, 1920] };
  for (const [d, [w, h]] of Object.entries(port)) {
    fs.writeFileSync(path.join(res, `drawable-port-${d}`, 'splash.png'), await shot(p, splash(w, h), w, h, false));
    fs.writeFileSync(path.join(res, `drawable-land-${d}`, 'splash.png'), await shot(p, splash(h, w), h, w, false));
  }
  fs.writeFileSync(path.join(res, 'drawable', 'splash.png'), await shot(p, splash(480, 800), 480, 800, false));
  fs.writeFileSync(path.join(res, 'values', 'ic_launcher_background.xml'), '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#3D7FC4</color>\n</resources>\n');
  await b.close();
  console.log('Ícones e telas de abertura do Android gerados.');
})();
