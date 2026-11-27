# Backup e restauração

Em **Configurações → Backup e restauração**.

## Exportar
Escolha o que exportar:
- **Dados financeiros** — entradas, despesas, gastos fixos e categorias (inclui contas e transferências, das quais dependem);
- **Contas e carteiras** — contas, saldos iniciais e transferências;
- **Agenda, clientes e serviços**;
- **Configurações visuais** — tema e fundo, incluindo fotos e vídeos.

Com **Proteger com senha** (recomendado), o arquivo é cifrado com AES-256-GCM e chave derivada da senha (PBKDF2-SHA-256, 310 mil iterações). Sem a senha, ninguém abre o arquivo — nem você: **guarde a senha**.

No computador, o app pergunta onde salvar. No celular, abre a opção de salvar/compartilhar (Arquivos, Drive, e-mail…).

O formato é o mesmo no computador e no celular: um backup feito em um abre no outro.

## Restaurar
**Restaurar backup** aceita: backups deste app (com ou sem senha, de qualquer versão) e o arquivo de dados `agenda-financeira.json`.
- Backup **completo**: substitui todos os dados.
- Backup **parcial**: substitui só as seções que ele contém; o resto é mantido.

Antes de restaurar, o app guarda automaticamente uma cópia dos dados atuais.

## Cópias automáticas
Na pasta `backups` ao lado do arquivo de dados (computador e celular):
- uma cópia por dia (últimas 30);
- antes de restaurar um backup, de apagar todos os dados e ao abrir uma nova versão do app.

Para recuperar uma cópia automática: **Restaurar backup** → escolha o arquivo `agenda-financeira-....json` da pasta `backups`.

## Privacidade
- Nada é enviado para a internet automaticamente (sem sincronização na nuvem).
- A pasta `dados/` está no `.gitignore`: dados financeiros, clientes e fotos nunca vão para o GitHub.
- No Android, o backup automático do Google está desativado.

## Sincronização futura entre aparelhos
A arquitetura já separa o armazenamento (`DataStore` em `src/lib/storage.ts`, operações em `src/lib/dataDoc.ts`). Uma sincronização privada (por exemplo, por um servidor seu ou pasta compartilhada cifrada) pode ser adicionada implementando um novo `DataStore`, **somente com sua autorização**.
