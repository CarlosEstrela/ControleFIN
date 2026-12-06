# Financeira Compartilhada

Aplicação Next.js para controle financeiro compartilhado.

## Funcionalidades implementadas

- Cadastro e login com e-mail e senha.
- Criação e seleção de workspaces financeiros.
- Categorias por workspace e tipo de movimentação.
- Cadastro e listagem de receitas, despesas e investimentos.
- Edição de lançamentos, com controle de versão e suporte a alterações offline sincronizadas.
- Criação de recorrências semanais, mensais ou anuais com número definido de ocorrências (2 a 120); cada lançamento pode ser editado individualmente.
- Marcação individual de lançamentos pendentes como pagos.
- Cálculo de saldo atual e saldo previsto em centavos.
- Compras parceladas com geração automática das parcelas e rateio do restante de centavos.
- Orçamentos mensais por categoria e comparação com despesas realizadas.
- Convites de workspace com validade de sete dias, gestão de membros e perfis Admin/Editor/Visualizador.
- Ajuste manual de saldo com controle de versão e registro de auditoria.
- Service Worker para cache do shell, cache de transações/categorias no IndexedDB e fila persistente de lançamentos, pagamentos e parcelamentos offline.
- Push de operações com idempotência e detecção de conflito por versão.

Ainda não estão implementados: sincronização Pull incremental para refletir alterações de outros dispositivos, interface para resolver conflitos, edição/cancelamento de parcelamentos, criação de recorrências offline, cartões/faturas e relatórios gráficos.

## Desenvolvimento

1. Copie `.env.example` para `.env.local`.
2. Configure `MONGODB_URI`.
3. Defina `AUTH_SECRET` com um valor aleatório longo.
4. Execute `npm install`.
5. Execute `npm run dev`.

## Scripts

- `npm run dev` inicia o servidor local.
- `npm run lint` executa ESLint.
- `npm run build` gera a build de produção.

## Estrutura principal

- `src/app/api` contém os Route Handlers.
- `src/models` contém os schemas Mongoose.
- `src/lib/rbac.ts` centraliza autorização por workspace.
- `src/infrastructure/offline/local-db.ts` contém a persistência Dexie e a fila de sincronização.
