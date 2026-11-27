/**
 * Gera o instalador Windows a partir de release/win-unpacked com makensis.
 * Funciona no Linux (sem Wine) e no Windows. Uso: node scripts/make-installer.cjs
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = path.resolve(__dirname, '..');
const version = require(path.join(root, 'package.json')).version;
const src = path.join(root, 'release', 'win-unpacked');
if (!fs.existsSync(path.join(src, 'AgendaFinancas.exe'))) {
  console.error('release/win-unpacked não encontrado. Rode antes: npx electron-builder --win dir --x64');
  process.exit(1);
}
const cache = process.env.ELECTRON_BUILDER_CACHE || (process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA, 'electron-builder', 'Cache') : process.platform === 'darwin' ? path.join(os.homedir(), 'Library/Caches/electron-builder') : path.join(os.homedir(), '.cache/electron-builder'));
const nsisDir = path.join(cache, 'nsis', 'nsis-3.0.4.1');
let bin = process.env.MAKENSIS || (process.platform === 'win32' ? path.join(nsisDir, 'makensis.exe') : path.join(nsisDir, process.platform === 'darwin' ? 'mac' : 'linux', 'makensis'));
// No Windows (ex.: GitHub Actions), usa o NSIS instalado no sistema se o do cache não existir.
if (!fs.existsSync(bin) && process.platform === 'win32') {
  for (const p of ['C:\\Program Files (x86)\\NSIS\\makensis.exe', 'C:\\Program Files\\NSIS\\makensis.exe']) if (fs.existsSync(p)) bin = p;
}
const usingCache = bin.startsWith(nsisDir);
if (!fs.existsSync(bin)) {
  console.error('makensis não encontrado em', bin, '— rode uma vez "npx electron-builder --win nsis" para baixar o NSIS.');
  process.exit(1);
}
const out = path.join(root, 'release', `Agenda-Financas-Setup-${version}-win-x64.exe`);
const env = usingCache ? { ...process.env, NSISDIR: nsisDir } : process.env;
const flag = process.platform === 'win32' ? '/' : '-';
execFileSync(bin, [`${flag}V2`, `${flag}DVERSION=${version}`, `${flag}DSRCDIR=${src}`, `${flag}DOUTFILE=${out}`, path.join(root, 'installer', 'installer.nsi')], { stdio: 'inherit', env, cwd: path.join(root, 'installer') });
console.log('Instalador gerado:', out);
