/**
 * Grava ícone e informações de versão no AgendaFinancas.exe (Windows) usando resedit
 * (JavaScript puro — funciona ao compilar no Linux, sem Wine).
 */
const fs = require('fs');
const path = require('path');

exports.default = async function afterPack(ctx) {
  if (ctx.electronPlatformName !== 'win32') return;
  const ResEdit = await import('resedit');
  const { NtExecutable, NtExecutableResource, Resource, Data } = ResEdit;
  const exePath = path.join(ctx.appOutDir, `${ctx.packager.platformSpecificBuildOptions.executableName || ctx.packager.appInfo.productFilename}.exe`);
  const icoPath = path.resolve(__dirname, '../../build/icon.ico');
  const version = ctx.packager.appInfo.version;
  const exe = NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
  const res = NtExecutableResource.from(exe);
  const ico = Data.IconFile.from(fs.readFileSync(icoPath));
  // Substitui o grupo de ícones principal (id 1) do Electron pelo ícone do app.
  const groups = Resource.IconGroupEntry.fromEntries(res.entries);
  const groupId = groups.length ? groups[0].id : 1;
  const lang = groups.length ? groups[0].lang : 1033;
  Resource.IconGroupEntry.replaceIconsForResource(res.entries, groupId, lang, ico.icons.map((i) => i.data));
  const vi = Resource.VersionInfo.fromEntries(res.entries)[0] ?? Resource.VersionInfo.createEmpty();
  const [a, b, c] = version.split('.').map((n) => parseInt(n, 10) || 0);
  vi.setFileVersion(a, b, c, 0, lang);
  vi.setProductVersion(a, b, c, 0, lang);
  vi.setStringValues(
    { lang, codepage: 1200 },
    {
      FileDescription: 'Agenda & Finanças',
      ProductName: 'Agenda & Finanças',
      CompanyName: 'Agenda & Finanças',
      LegalCopyright: 'Uso pessoal e familiar',
      OriginalFilename: 'AgendaFinancas.exe',
      InternalName: 'AgendaFinancas',
      FileVersion: version,
      ProductVersion: version,
    },
  );
  vi.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
  console.log('  • ícone e versão gravados em', path.basename(exePath));
};
