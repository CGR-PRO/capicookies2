# Manual de instalação — Agenda & Finanças 2.0

O app é **local e offline**: seus dados ficam só no seu aparelho. A internet só é usada para a cotação de moedas e para verificar novas versões. Não é preciso instalar Node.js nem usar o terminal.

## Windows (computador)

1. Baixe `Agenda-Financas-Setup-<versão>-win-x64.exe` (do pacote `agenda-desktop.zip` ou da página de Releases do GitHub).
2. (Recomendado) Confira a integridade: o SHA-256 do arquivo deve ser igual ao do `SHA256SUMS.txt`. No PowerShell:
   `Get-FileHash .\Agenda-Financas-Setup-2.0.0-win-x64.exe -Algorithm SHA256`
3. Dê dois cliques no instalador.
   - Como o instalador **não tem certificado de assinatura de código** (custa caro e exige empresa registrada), o Windows SmartScreen pode avisar "O Windows protegeu o computador". Clique em **Mais informações → Executar assim mesmo**.
4. Siga o assistente. A instalação é só para o seu usuário (não pede senha de administrador) e cria atalhos na **Área de Trabalho** e no **Menu Iniciar**.
5. Abra o **Agenda & Finanças** pelo atalho.

**Onde ficam os dados:** `%APPDATA%\Agenda & Finanças\dados\agenda-financeira.json` (fotos/vídeos em `midia\`, cópias de segurança diárias em `backups\`). Em **Configurações → Backup e restauração → Abrir pasta dos dados** você abre essa pasta.

**Trazer os dados da versão de navegador (`npm run dev`):** em Configurações → Backup e restauração → **Restaurar backup**, escolha o arquivo `capicookies2\dados\agenda-financeira.json` (ou um backup exportado).

**Desinstalar:** Configurações do Windows → Aplicativos → Agenda & Finanças. Os dados **não** são apagados; remova a pasta acima manualmente se quiser.

## macOS

O instalador do Mac só pode ser gerado num Mac. O workflow do GitHub Actions (`.github/workflows/release.yml`) gera `.dmg` e `.zip` automaticamente ao publicar uma versão.
Sem certificado Apple Developer, o app sai **sem assinatura**: na primeira vez, clique com o botão direito no app → **Abrir** → **Abrir**. (Para distribuir sem esse aviso é necessário Apple Developer Program e notarização — veja os segredos opcionais no workflow.)

## Android (celular)

1. Copie `agenda-financas-<versão>.apk` para o celular (ou baixe pelo navegador do celular).
2. Toque no arquivo. Se o Android pedir, permita **"Instalar apps desconhecidos"** para o app que você usou para abrir o arquivo (Arquivos, Chrome…).
3. Toque em **Instalar** e depois em **Abrir**.
   - O Google Play Protect pode avisar que o app é desconhecido (não vem da Play Store): toque em **Mais detalhes → Instalar mesmo assim**.

Requisitos: Android 7.0 ou mais recente.

**Onde ficam os dados:** no armazenamento privado do app (`dados/agenda-financeira.json`, com cópias diárias). O backup automático do Google está **desativado** de propósito (nada vai para a nuvem sem você querer). Para levar os dados a outro aparelho, use **Configurações → Backup e restauração → Exportar** (abre a opção de salvar/compartilhar o arquivo).

**Assinatura:** o APK é assinado com a chave própria do app. Guarde a chave (pacote separado `agenda-assinatura-android`) — **as próximas versões precisam ser assinadas com a mesma chave** para instalar por cima sem perder os dados.

## iPhone / iPad (iOS)

O projeto iOS está pronto em `mobile/ios`, mas um app para iPhone **só pode ser instalado se for assinado pela Apple**. Não há um arquivo IPA neste pacote porque um IPA sem assinatura não instala em iPhones comuns.

Para instalar de forma privada você precisa de:
- um **Mac com Xcode** (versão recente);
- um **Apple ID** (gratuito: o app expira em 7 dias e precisa ser reinstalado) **ou** o **Apple Developer Program** (US$ 99/ano: até 1 ano, TestFlight ou distribuição Ad Hoc para os aparelhos da família).

Passos no Mac:
```bash
git clone <seu repositório> && cd capicookies2
npm ci
cd mobile && npm ci && npm run ios
npx cap open ios
```
No Xcode: selecione o projeto **App** → **Signing & Capabilities** → escolha seu **Team** → conecte o iPhone → **Run**. Para enviar à família, use **Product → Archive** e distribua por **TestFlight** ou **Ad Hoc**.

## Versão de navegador (desenvolvimento)

Continua disponível com `npm run dev` (dados em `dados/agenda-financeira.json` na pasta do projeto).
