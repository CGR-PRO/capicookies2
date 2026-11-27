// Compila main.ts e preload.ts (com a lógica de dados compartilhada) para app/*.cjs.
const esbuild = require('esbuild');
const path = require('path');
const fs = require('fs');
const root = path.resolve(__dirname, '..');
const common = { bundle: true, platform: 'node', target: 'node20', format: 'cjs', external: ['electron'], logLevel: 'info', sourcemap: false, legalComments: 'none' };
Promise.all([
  esbuild.build({ ...common, entryPoints: [path.join(root, 'src/main.ts')], outfile: path.join(root, 'app/main.cjs') }),
  esbuild.build({ ...common, entryPoints: [path.join(root, 'src/preload.ts')], outfile: path.join(root, 'app/preload.cjs') }),
]).then(() => {
  fs.copyFileSync(path.join(root, '../build/icon.png'), path.join(root, 'app/icon.png'));
}).catch(() => process.exit(1));
