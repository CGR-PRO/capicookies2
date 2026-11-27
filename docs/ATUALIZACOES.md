# Atualizações pelo GitHub

Cada versão do app consulta o **seu** repositório no GitHub Releases:

| Versão | Repositório padrão | Arquivo |
|---|---|---|
| Desktop (Windows/macOS) | `cgr-pro/capicookies2` | `Agenda-Financas-Setup-x.y.z-win-x64.exe`, `.dmg` |
| Mobile (Android) | `cgr-pro/capicookies2` hoje; `cgr-pro/agenda-mobile` quando ele for criado | `agenda-financas-x.y.z.apk` |

O repositório pode ser trocado em **Configurações → Atualizações**.

## Verificar e instalar uma nova versão

1. **Configurações → Atualizações → Verificar atualizações.** O app mostra a versão instalada, a última disponível, a data e as novidades.
2. Clique em **Baixar** (ou em **Página de versões**).
3. (Recomendado) Em **Conferir instalador baixado**, escolha o arquivo: o app calcula o SHA-256 e compara com o publicado. Se não conferir, **não instale**.
4. Instale **por cima** da versão atual:
   - Windows: rode o novo instalador (feche o app antes).
   - Android: abra o novo APK (assinado com a mesma chave) → Atualizar.
5. Ao abrir a nova versão, o app faz uma **cópia de segurança automática** dos dados antes de qualquer migração (pasta `backups`, arquivo `...antes-da-versao-x.y.z...`). Seus dados são preservados.

## Repositório privado

Repositórios privados não respondem à consulta pública (o app avisa "repositório é privado"). Opções:
- **Manual (recomendado):** entre no GitHub com sua conta, abra a página **Releases** do repositório e baixe o instalador.
- **Desktop:** informe um token pessoal *fine-grained* com permissão somente de leitura em **Contents** daquele repositório (GitHub → Settings → Developer settings → Fine-grained tokens). Ele fica guardado **cifrado pelo sistema operacional** e nunca vai para o app, para o instalador nem para os backups.

Nenhum token está embutido no app ou nos instaladores.

## Publicar uma nova versão (para quem mantém o projeto)

```bash
node scripts/set-version.cjs 2.0.1
```
Atualize o `CHANGELOG.md` (seção `## 2.0.1`), faça o commit e crie a tag:
```bash
git tag v2.0.1
```
```bash
git push origin v2.0.1
```
O workflow **Release** (`.github/workflows/release.yml`) compila Windows, macOS e Android, gera `SHA256SUMS.txt` e publica o Release com as notas do CHANGELOG.

Configure antes os segredos do repositório (Settings → Secrets and variables → Actions):
`AGENDA_KEYSTORE_B64` (a chave `.jks` em base64), `AGENDA_KEYSTORE_PASSWORD`, `AGENDA_KEY_ALIAS`, `AGENDA_KEY_PASSWORD`.
Para gerar o base64 da chave no Linux/macOS: `base64 -w0 agenda-financas-release.jks` (no Windows PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("agenda-financas-release.jks"))`).

### Compilar localmente

- Desktop Windows: `cd desktop && npm ci && npm run dist:win` (no Linux usa o makensis do cache do electron-builder; não precisa de Wine).
- Android: com Android SDK e Java 21, `cd mobile && npm ci && npm run apk` (assinatura lida de `mobile/android/keystore.properties`, que nunca vai para o Git).
