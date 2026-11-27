# Organização dos repositórios

| Repositório | Conteúdo | Visibilidade |
|---|---|---|
| `cgr-pro/capicookies2` (agenda-desktop) | código completo: app web, `desktop/` (Electron) e `mobile/` (Capacitor) | privado |
| `cgr-pro/agenda-mobile` (a criar) | Releases da versão Android/iOS (e, se preferir, uma cópia da pasta `mobile/`) | privado |

As duas versões usam **o mesmo código do app e o mesmo formato de dados e de backup** (`src/`), por isso as regras financeiras são sempre idênticas.

## Criar o repositório `agenda-mobile`
1. No GitHub: **New repository** → nome `agenda-mobile` → **Private** → criar.
2. Para publicar os APKs nele, rode o workflow Release com `GH_TOKEN` de um token com acesso a esse repositório, ou envie o APK manualmente em **Releases → Draft a new release**.
3. Em cada celular: Configurações → Atualizações → repositório `cgr-pro/agenda-mobile`.

## Nunca versionar
Senhas, tokens, chaves (`*.jks`, `*.keystore`, `keystore.properties`), a pasta `dados/`, backups exportados e dados de clientes. Isso já está no `.gitignore`.

## Tags e Releases
Versões semânticas (`v2.0.0`, `v2.0.1`…). Cada tag `v*` enviada ao GitHub dispara o workflow **Release** (ver `docs/ATUALIZACOES.md`).
