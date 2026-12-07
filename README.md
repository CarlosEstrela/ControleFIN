# Financeira Compartilhada

Aplicação Next.js para controle financeiro compartilhado.

## Funcionalidades implementadas

- Cadastro e login com e-mail e senha.
- Página de conta para atualizar o nome e alterar a senha com confirmação da senha atual.
- Criação e seleção de workspaces financeiros.
- Categorias por workspace e tipo de movimentação.
- Cadastro e listagem de receitas, despesas e investimentos.
- Campo opcional de detalhes (até 2.000 caracteres) nos lançamentos, incluindo recorrências, parcelamentos e edição.
- Edição de lançamentos, com controle de versão e suporte a alterações offline sincronizadas.
- Exclusão lógica de lançamentos com restauração pela lixeira em Minha conta (disponível para administradores do workspace).
- Criação de recorrências semanais, mensais ou anuais com número definido de ocorrências (2 a 120); cada lançamento pode ser editado individualmente.
- Marcação individual de lançamentos pendentes como pagos.
- Cálculo de saldo atual e saldo previsto em centavos.
- Compras parceladas com geração automática das parcelas e rateio do restante de centavos.
- Orçamentos mensais por categoria e comparação com despesas realizadas.
- Convites de workspace por e-mail com validade de sete dias, compartilhamento do link pelo celular, entrada automática no workspace convidado, gestão de membros e perfis Admin/Editor/Visualizador.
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

Para testar em um celular na mesma rede, acesse o endereço LAN do computador (por exemplo, `http://<IP-do-computador>:3000`) e deixe `NEXTAUTH_URL` sem definir; assim, o login usa o mesmo host aberto no navegador. O Next.js permite origens RFC1918 IPv4 locais (`10/8`, `172.16/12` e `192.168/16`) e loopback nas Server Actions. Em produção, configure `NEXTAUTH_URL` com a URL pública HTTPS da aplicação e ajuste `allowedOrigins` somente se houver um proxy com origem distinta.

## Scripts

- `npm run dev` inicia o servidor local.
- `npm run dev:webpack` inicia o servidor local com Webpack (útil em Termux quando Turbopack não está disponível).
- `npm run lint` executa ESLint.
- `npm run build` gera a build de produção.
- `npm run build:webpack` gera a build de produção com Webpack; a integração PostCSS do Tailwind gera o CSS também nesse bundler.

## Estrutura principal

- `src/app/api` contém os Route Handlers.
- `src/models` contém os schemas Mongoose.
- `src/lib/rbac.ts` centraliza autorização por workspace.
- `src/infrastructure/offline/local-db.ts` contém a persistência Dexie e a fila de sincronização.
