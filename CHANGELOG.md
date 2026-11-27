# Histórico de alterações

## 2.0.0 — 2026-11-27

### Novo
- **Meus Serviços**: serviços, clientes e tipos de serviço personalizados; status do serviço (agendado, em andamento, concluído, reagendado, cancelado) e do pagamento (pendente, parcial, pago, atrasado); duplicar, reagendar, filtros, pesquisa e indicadores.
- **Registrar pagamento**: integral ou parcial, escolhendo a conta, a data e a forma de pagamento. Cria uma entrada vinculada ao serviço, com correção e estorno sem duplicar valores.
- Serviços aparecem automaticamente na **Agenda** (mês, semana e dia) e em **Próximos serviços** no dashboard.
- **Backups por seção** (financeiro, contas, agenda/serviços, visual) com **senha opcional** (AES-GCM). Importa backups antigos e o arquivo de dados.
- Cópias de segurança automáticas antes de restaurar, de apagar e ao atualizar o app.
- **Versão desktop** instalável (Windows) e **versão mobile** (Android), com os dados guardados no próprio aparelho e funcionamento offline.
- Seção **Atualizações** nas Configurações.

### Alterado
- **Lançamentos retroativos** (data anterior a hoje) entram nos relatórios do mês, mas **não alteram o saldo atual**. Lançamentos de hoje alteram o saldo, e os futuros só passam a valer no dia. Cada lançamento guarda se alterou o saldo, e a passagem dos dias não muda isso.
- Pagamentos de gastos fixos e de serviços seguem a mesma regra.
- Novo ícone do app.

### Corrigido
- Títulos longos não vazam mais das células do calendário mensal.
- Modais abertos um sobre o outro: só o de cima responde ao Esc e ao Tab.

## 1.3.0
- Dados salvos em arquivo (`dados/agenda-financeira.json`) em vez do cache do navegador, com cópias diárias.

## 1.2.0
- Resultado financeiro mensal, contas secundárias, transferências e conversão de moedas por conta.

## 1.1.0
- Cotação EUR/BRL intradiária e máscara monetária automática.

## 1.0.0
- Primeira versão: dashboard, agenda, entradas, despesas, gastos fixos, histórico, conversor e configurações.
