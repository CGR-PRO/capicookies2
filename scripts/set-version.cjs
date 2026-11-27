/**
 * Define a mesma versão no app web, no desktop e no mobile.
 * Uso: node scripts/set-version.cjs 2.0.1   (depois: atualize o CHANGELOG.md, faça commit e crie a tag v2.0.1)
 */
const fs = require('fs');
const path = require('path');
const v = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(v || '')) {
  console.error('Informe a versão no formato x.y.z');
  process.exit(1);
}
for (const f of ['package.json', 'desktop/package.json', 'mobile/package.json']) {
  const p = path.join(__dirname, '..', f);
  const d = JSON.parse(fs.readFileSync(p, 'utf8'));
  d.version = v;
  fs.writeFileSync(p, JSON.stringify(d, null, 2) + '\n');
  console.log(`${f} → ${v}`);
}
const ch = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8');
if (!ch.includes(`## ${v}`)) console.warn(`Lembrete: adicione a seção "## ${v}" ao CHANGELOG.md.`);
