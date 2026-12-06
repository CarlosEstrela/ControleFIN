# **Especificação revisada — Controle Financeiro Compartilhado**

Decisões de arquitetura definidas

Com essas escolhas, o projeto deixa de ser apenas um controle financeiro pessoal e passa a ser um **sistema financeiro compartilhado, multiusuário, com funcionamento offline e sincronização de dados**.

Isso muda principalmente quatro partes da arquitetura:

1. Precisamos de uma entidade central chamada **Financial Workspace**, que representa uma conta financeira compartilhada.
2. O controle de saldo precisa suportar ajustes manuais sem perder a continuidade automática entre meses.
3. Parcelamentos precisam ter uma estrutura própria, relacionando uma compra original às suas parcelas.
4. O frontend precisa ter uma camada local de persistência e sincronização para permitir operações sem conexão.

Minha recomendação é manter Next.js e MongoDB, mas estruturar o sistema como uma aplicação PWA com uma arquitetura orientada a módulos e sincronização offline-first.

## **1. Decisões consolidadas**

| Decisão          | Definição           | Impacto                        |
| ---------------- | ------------------- | ------------------------------ |
| Usuários         | Compartilhado       | Multiusuário e permissões      |
| Saldo mensal     | Automático + manual | Histórico de ajustes           |
| Parcelamentos    | Sim                 | Controle de compras e parcelas |
| Importação Excel | Não                 | Banco começa vazio             |
| Offline          | Sim                 | PWA, IndexedDB e sincronização |

### **Conceito central: Financial Workspace**

Em vez de associar cada lançamento diretamente a um usuário, todos os dados financeiros pertencerão a um espaço financeiro.

**Workspace — Casa**

Conta financeira compartilhada

**Usuário A**

Admin

Gerencia membros e dados

**Usuário B**

Editor

Gerencia movimentações

**Dados compartilhados**

&#x20;Lançamentos

&#x20;Orçamentos

&#x20;Categorias

&#x20;Parcelamentos

**Regra fundamental:** os usuários não possuem cópias independentes dos dados financeiros. Eles acessam e manipulam os mesmos dados do workspace, respeitando suas permissões.

Isso também permite que futuramente você tenha mais de um workspace, por exemplo:

- Casa.
- Finanças pessoais.
- Pequeno negócio.
- Projeto compartilhado.

# **2. Requisitos funcionais adicionais**

## **RF12 — Gerenciamento de espaços financeiros**

Essencial

O sistema deverá permitir criar e gerenciar espaços financeiros compartilhados.

Funcionalidades:

- Criar workspace.
- Definir nome e descrição.
- Convidar usuários por e-mail.
- Aceitar ou recusar convites.
- Remover participantes.
- Consultar participantes.
- Definir permissões.
- Alternar entre workspaces.

### **Perfis de acesso**

| Permissão                         | Admin | Editor   | Visualizador |
| --------------------------------- | ----- | -------- | ------------ |
| Visualizar lançamentos            | Sim   | Sim      | Sim          |
| Criar lançamentos                 | Sim   | Sim      | Não          |
| Editar lançamentos                | Sim   | Sim      | Não          |
| Excluir lançamentos               | Sim   | Restrito | Não          |
| Gerenciar categorias              | Sim   | Sim      | Não          |
| Gerenciar orçamento               | Sim   | Sim      | Não          |
| Gerenciar membros                 | Sim   | Não      | Não          |
| Alterar configurações financeiras | Sim   | Não      | Não          |

**Regras de negócio:**

- O criador do workspace será inicialmente seu administrador.
- Um usuário poderá participar de vários workspaces.
- Um workspace poderá possuir vários usuários.
- Não será permitido acessar dados de outro workspace sem associação ativa.
- Cada operação deverá validar a associação e a permissão do usuário no backend.
- A remoção de um usuário não deverá excluir os lançamentos que ele criou.

Também recomendo registrar quem criou e quem alterou cada lançamento. Em uma conta compartilhada, isso é importante para rastreabilidade.

## **RF13 — Saldo inicial automático e manual**

Essencial

O sistema deverá suportar dois mecanismos de definição do saldo inicial.

**Modo automático**

O saldo inicial de um mês será herdado do saldo final do mês anterior.

**Modo manual**

O administrador poderá definir um saldo inicial específico para determinado mês.

**Modo híbrido — padrão recomendado**

- Todos os meses herdam automaticamente o saldo final do anterior.
- O usuário poderá realizar um ajuste manual.
- O ajuste deverá ser registrado como uma operação própria.
- O histórico de ajustes deverá ser preservado.
- Alterações retroativas deverão recalcular os saldos dos meses seguintes.

Exemplo:

| Mês       | Saldo herdado | Ajuste   | Saldo inicial |
| --------- | ------------- | -------- | ------------- |
| Janeiro   | R$ 0          | R$ 2.000 | R$ 2.000      |
| Fevereiro | R$ 3.000      | R$ 0     | R$ 3.000      |
| Março     | R$ 4.500      | -R$ 500  | R$ 4.000      |

A fórmula passa a ser:

\\[ SaldoInicial_m = SaldoFinal\_{m-1} + Ajustes_m \\]

\\[ SaldoFinal_m = SaldoInicial_m + ReceitasPagas - DespesasPagas - InvestimentosPagos \\]

É importante separar o ajuste de saldo de uma receita ou despesa comum, para que ele não distorça os relatórios financeiros.

**Atenção:** o saldo previsto deverá considerar também os lançamentos pendentes, enquanto o saldo atual deverá considerar somente os efetivamente pagos.

## **RF14 — Controle de parcelamentos**

Essencial

O sistema deverá permitir registrar compras parceladas e acompanhar suas parcelas.

Cada compra parcelada terá:

- Descrição.
- Valor total.
- Quantidade de parcelas.
- Valor de cada parcela.
- Data da compra.
- Primeira data de vencimento.
- Categoria e subcategoria.
- Forma de pagamento.
- Cartão ou conta relacionada, quando aplicável.
- Status das parcelas.

### **Exemplo**

**Compra de notebook**

Parcelado

# **R$ 3.600,00**

12 parcelas de R$ 300,00

4 de 12 parcelas pagas

33,3%

Parcelas pagas

**R$ 1.200,00**

Parcelas restantes

**R$ 2.400,00**

Próximo vencimento

**10/01/2027**

### **Regras de negócio**

1. O sistema deverá gerar automaticamente todas as parcelas.
2. Cada parcela será um compromisso financeiro individual.
3. O pagamento de uma parcela não deverá alterar o status das demais.
4. O sistema deverá permitir antecipar parcelas.
5. O sistema deverá permitir editar ou cancelar um parcelamento.
6. Alterações no parcelamento deverão atualizar somente as parcelas afetadas.
7. Parcelas futuras deverão aparecer nos meses correspondentes.
8. Cada parcela deverá possuir seu próprio status de pagamento.
9. O sistema deverá permitir identificar a compra original a partir de qualquer parcela.

**Decisão importante de arquitetura:** a compra parcelada não deve ser contabilizada como uma despesa integral no momento do cadastro. Cada parcela deverá ser considerada no mês correspondente, evitando contabilizar R$ 3.600 em janeiro quando a obrigação é de R$ 300 mensais.

Também recomendo distinguir data da compra, competência financeira e vencimento da parcela.

Isso será especialmente importante para compras no cartão de crédito.

## **3. RF15 — Funcionamento offline e sincronização**

Essencial

Esta é a alteração técnica mais significativa do projeto.

O aplicativo deverá continuar permitindo consultas e operações financeiras mesmo sem conexão com a internet.

Recomendo implementar uma arquitetura **Offline First**, utilizando PWA e IndexedDB.

### **Comportamento esperado**

**Aplicação no dispositivo**

Next.js PWA

**IndexedDB**

Dados locais, cache e fila de sincronização

Sincronização quando houver conexão

**Next.js API**

Validação, autorização e resolução de conflitos

**MongoDB**

Persistência central compartilhada

### **Funcionalidades offline**

O usuário deverá conseguir:

- Consultar lançamentos previamente sincronizados.
- Consultar categorias e subcategorias.
- Consultar orçamento.
- Consultar saldos e relatórios disponíveis localmente.
- Criar novos lançamentos.
- Editar lançamentos existentes.
- Marcar lançamentos como pagos.
- Criar compras parceladas.
- Consultar o histórico de operações pendentes de sincronização.

### **Sistema de sincronização**

Cada operação realizada offline deverá ser armazenada em uma fila local.

Exemplo:

```
interface SyncOperation {
  id: string;
  workspaceId: string;
  userId: string;
  entity: string;
  entityId: string;
  operation: "create" | "update" | "delete";
  payload: Record<string, unknown>;
  createdAt: string;
  status: "pending" | "syncing" | "synced" | "error";
  retryCount: number;
}
```

**Fluxo de sincronização:**

1. Usuário realiza uma operação.
2. Aplicação atualiza a interface imediatamente.
3. Operação é salva no IndexedDB.
4. Operação entra na fila de sincronização.
5. Quando a conexão retorna, o sistema envia as operações.
6. Backend valida usuário, workspace e dados.
7. MongoDB persiste as alterações.
8. Aplicação recebe confirmação.
9. Operação é removida da fila pendente.

### **Regras para conflitos**

Como teremos vários usuários utilizando a mesma conta, precisamos considerar alterações simultâneas.

Exemplo:

- Usuário A abre uma despesa de R$ 200.
- Usuário B altera a despesa para R$ 250.
- Usuário A, ainda offline, altera a mesma despesa para R$ 180.
- Usuário A retorna à internet.

O sistema não deverá simplesmente sobrescrever os R$ 250 com R$ 180.

Regras recomendadas:

| Situação                                      | Comportamento            |
| --------------------------------------------- | ------------------------ |
| Novo lançamento com ID único                  | Aceitar e sincronizar    |
| Edição de registro sem conflito               | Atualizar normalmente    |
| Edição de registro alterado por outro usuário | Detectar conflito        |
| Exclusão de registro já alterado              | Solicitar resolução      |
| Operação enviada duas vezes                   | Processar apenas uma vez |
| Usuário sem permissão                         | Rejeitar operação        |

**Estratégia recomendada:**

- Utilizar UUID para identificar operações e entidades criadas offline.
- Utilizar controle otimista de concorrência com `version`.
- Registrar `updatedAt` e `updatedBy`.
- Implementar idempotência no backend.
- Não aplicar simplesmente Last Write Wins em operações financeiras.
- Disponibilizar uma tela de conflitos para o usuário resolver divergências.

Para lançamentos financeiros, uma edição conflitante deve permitir visualizar o valor local e o valor do servidor antes de escolher qual versão manter.

### **Indicadores de sincronização**

A interface deverá apresentar claramente o estado da conexão.

&#x20;Sincronizado

Todos os dados enviados.

&#x20;Pendente

Existem operações aguardando envio.

&#x20;Erro

Existem operações que precisam de atenção.

&#x20;Offline

Aplicação funcionando localmente.

**Importante:** o navegador pode suspender ou impedir a execução de tarefas em segundo plano. Portanto, a sincronização deverá acontecer também ao abrir o aplicativo, recuperar a conexão e realizar operações enquanto online. Não dependa exclusivamente de Background Sync.

# **4. Arquitetura técnica revisada**

## **Stack recomendada**

| Camada               | Tecnologia               | Responsabilidade     |
| -------------------- | ------------------------ | -------------------- |
| Frontend             | Next.js App Router       | Aplicação web        |
| Linguagem            | TypeScript               | Tipagem              |
| UI                   | Tailwind CSS + shadcn/ui | Interface            |
| Backend              | Next.js Route Handlers   | API                  |
| Banco                | MongoDB Atlas            | Persistência         |
| ODM                  | Mongoose                 | Modelos e consultas  |
| Validação            | Zod                      | Validação de dados   |
| Estado               | Zustand                  | Estado global        |
| Persistência offline | Dexie.js                 | IndexedDB            |
| PWA                  | Serwist                  | Service Worker       |
| Gráficos             | Recharts                 | Dashboard            |
| Autenticação         | Auth.js                  | Sessões e identidade |
| Datas                | date-fns                 | Manipulação de datas |

Uma observação: o Service Worker deverá cuidar do cache de recursos estáticos e da experiência de instalação. O Dexie/IndexedDB deverá cuidar dos dados financeiros locais e da fila de sincronização. São responsabilidades diferentes.

## **4.1 Nova arquitetura de módulos**

A organização deverá refletir as novas responsabilidades do sistema.

```
src/
├── app/
│   ├── (auth)/
│   │   ├── login/
│   │   └── register/
│   │
│   ├── (app)/
│   │   ├── dashboard/
│   │   ├── transactions/
│   │   ├── budgets/
│   │   ├── reports/
│   │   ├── installments/
│   │   ├── workspaces/
│   │   ├── categories/
│   │   └── settings/
│   │
│   └── api/
│       ├── auth/
│       ├── workspaces/
│       ├── transactions/
│       ├── installments/
│       ├── budgets/
│       ├── balances/
│       ├── categories/
│       ├── reports/
│       └── sync/
│
├── components/
│   ├── ui/
│   ├── layout/
│   ├── dashboard/
│   ├── transactions/
│   ├── installments/
│   ├── sync/
│   └── workspaces/
│
├── modules/
│   ├── auth/
│   ├── workspaces/
│   ├── transactions/
│   ├── installments/
│   ├── budgets/
│   ├── balances/
│   ├── categories/
│   ├── reports/
│   └── synchronization/
│
├── infrastructure/
│   ├── database/
│   ├── offline/
│   │   ├── local-db.ts
│   │   ├── sync-queue.ts
│   │   └── sync-engine.ts
│   ├── auth/
│   └── pwa/
│
├── models/
├── schemas/
├── services/
├── hooks/
└── types/
```

A separação entre módulos de negócio e infraestrutura é importante: o módulo de lançamentos não precisa conhecer os detalhes internos do IndexedDB, por exemplo.

# **5. Modelagem MongoDB revisada**

Abaixo está a nova proposta de coleções.

## **5.1 users**

Identidade dos usuários.

```
{
  _id: ObjectId,
  name: string,
  email: string,
  passwordHash: string,
  createdAt: Date,
  updatedAt: Date
}
```

## **5.2 workspaces**

Representa o espaço financeiro.

```
{
  _id: ObjectId,
  name: string,
  description?: string,
  ownerId: ObjectId,
  currency: "BRL",
  timezone: "America/Sao_Paulo",
  createdAt: Date,
  updatedAt: Date
}
```

## **5.3 workspaceMembers**

Relaciona usuários aos workspaces.

```
{
  _id: ObjectId,
  workspaceId: ObjectId,
  userId: ObjectId,
  role: "admin" | "editor" | "viewer",
  status: "active" | "invited" | "removed",
  invitedBy?: ObjectId,
  joinedAt?: Date
}
```

Criar índice único em `{ workspaceId, userId }`.

## **5.4 transactions**

```
{
  _id: string, // UUID
  workspaceId: ObjectId,

  description: string,
  amount: number,

  type: "income" | "expense" | "investment",

  categoryId: ObjectId,
  subcategoryId?: ObjectId,

  paymentMethodId?: ObjectId,

  transactionDate: Date,
  dueDate?: Date,
  paidAt?: Date,

  status: "paid" | "pending" | "cancelled",

  installmentGroupId?: string,
  installmentNumber?: number,

  createdBy: ObjectId,
  updatedBy: ObjectId,

  version: number,

  createdAt: Date,
  updatedAt: Date
}
```

O campo `amount` deverá ser armazenado em centavos inteiros, por exemplo, R$ 125,90 como `12590`, para evitar erros de precisão de ponto flutuante.

O `transactionDate` representa a data de competência do lançamento, enquanto `dueDate` representa o vencimento. `paidAt` registra quando ocorreu o pagamento efetivo.

## **5.5 installmentGroups**

Representa a compra original.

```
{
  _id: string,
  workspaceId: ObjectId,

  description: string,
  totalAmount: number,

  totalInstallments: number,
  installmentAmount: number,

  purchaseDate: Date,
  firstDueDate: Date,

  categoryId: ObjectId,
  subcategoryId?: ObjectId,

  paymentMethodId?: ObjectId,

  createdBy: ObjectId,
  createdAt: Date,
  updatedAt: Date
}
```

## **5.6 budgets**

```
{
  _id: ObjectId,
  workspaceId: ObjectId,

  year: number,
  month: number,

  categoryId: ObjectId,
  subcategoryId?: ObjectId,

  plannedAmount: number,
  spendingLimit?: number,

  createdAt: Date,
  updatedAt: Date
}
```

## **5.7 monthlyBalances**

```
{
  _id: ObjectId,
  workspaceId: ObjectId,

  year: number,
  month: number,

  openingBalance: number,

  mode: "automatic" | "manual",
  manualAdjustment: number,

  version: number,

  updatedBy: ObjectId,
  updatedAt: Date
}
```

Ajustes manuais devem também gerar registros de auditoria.

## **5.8 syncOperations**

Registro de operações processadas pelo servidor para garantir idempotência.

```
{
  _id: string, // operation UUID
  workspaceId: ObjectId,
  userId: ObjectId,

  operation: "create" | "update" | "delete",
  entity: string,
  entityId: string,

  processedAt: Date,
  result: "success" | "conflict" | "rejected"
}
```

Essa coleção deverá ter um índice único para o ID da operação.

## **5.9 auditLogs**

Histórico de operações financeiras e administrativas.

```
{
  _id: ObjectId,
  workspaceId: ObjectId,
  userId: ObjectId,

  entity: string,
  entityId: string,

  action: "create" | "update" | "delete",
  previousData?: object,
  newData?: object,

  createdAt: Date
}
```

Isso permite responder perguntas como: quem alterou uma despesa, qual era o valor anterior e quando ocorreu a mudança.

# **6. API revisada**

Além dos endpoints anteriores, teremos novos recursos para compartilhamento, parcelamentos, ajustes de saldo e sincronização.

| Método | Endpoint                              | Responsabilidade              |
| ------ | ------------------------------------- | ----------------------------- |
| GET    | `/api/workspaces`                     | Listar workspaces             |
| POST   | `/api/workspaces`                     | Criar workspace               |
| POST   | `/api/workspaces/:id/invitations`     | Convidar membro               |
| PATCH  | `/api/workspaces/:id/members/:userId` | Alterar permissão             |
| DELETE | `/api/workspaces/:id/members/:userId` | Remover membro                |
| GET    | `/api/transactions`                   | Listar lançamentos            |
| POST   | `/api/transactions`                   | Criar lançamento              |
| PATCH  | `/api/transactions/:id`               | Atualizar lançamento          |
| POST   | `/api/installments`                   | Criar parcelamento            |
| GET    | `/api/installments`                   | Listar parcelamentos          |
| PATCH  | `/api/installments/:id`               | Atualizar parcelamento        |
| GET    | `/api/balances`                       | Consultar saldos              |
| POST   | `/api/balances/adjustments`           | Ajustar saldo                 |
| GET    | `/api/sync/pull`                      | Buscar alterações do servidor |
| POST   | `/api/sync/push`                      | Enviar operações locais       |
| GET    | `/api/sync/status`                    | Consultar sincronização       |
| GET    | `/api/audit-logs`                     | Consultar histórico           |

### **Estratégia de sincronização**

Recomendo implementar dois mecanismos:

**Push:** dispositivo envia operações locais pendentes.

**Pull:** dispositivo busca alterações realizadas por outros usuários.

Exemplo de contrato:

```
// POST /api/sync/push

{
  workspaceId: string,
  operations: [
    {
      id: "operation-uuid",
      entity: "transaction",
      entityId: "transaction-uuid",
      operation: "create",
      payload: {},
      baseVersion: null
    }
  ]
}
```

```
// GET /api/sync/pull

{
  workspaceId: string,
  cursor: "last-sync-cursor"
}
```

A resposta do Pull deverá trazer alterações desde o último cursor, incluindo informações necessárias para atualizar ou invalidar registros locais.

**Importante:** utilizar um cursor baseado em sequência de alterações do servidor, e não somente `updatedAt`, para evitar perder atualizações quando vários registros possuem timestamps próximos.

Para evitar sincronização parcial inconsistente, o backend deverá processar operações individualmente e retornar o resultado de cada uma.

# **7. Regras financeiras que precisam ser formalizadas**

Existem três pontos que considero especialmente importantes antes de começar a desenvolver.

### **7.1 Diferença entre competência e pagamento**

O sistema deverá separar:

- Data da compra ou lançamento.
- Data de vencimento.
- Data efetiva do pagamento.

Isso permitirá visualizar tanto os compromissos financeiros quanto o fluxo real de caixa.

### **7.2 Cartões de crédito**

Como a planilha já possui formas de pagamento relacionadas a cartões, recomendo preparar a arquitetura para cartões de crédito.

Uma evolução natural seria ter:

- Cadastro de cartões.
- Dia de fechamento.
- Dia de vencimento.
- Compras vinculadas ao cartão.
- Parcelas vinculadas à compra.
- Controle de faturas.

Um cuidado contábil importante: a compra no cartão e o pagamento da fatura não podem ser contabilizados como duas despesas. A arquitetura deverá separar a obrigação gerada pela compra da liquidação financeira da fatura.

Minha sugestão é implementar o cadastro de cartões e parcelamentos inicialmente, deixando o gerenciamento completo de faturas para uma segunda etapa.

### **7.3 Saldo compartilhado**

O saldo deverá representar o dinheiro disponível no workspace, e não a soma dos saldos individuais dos participantes.

Também recomendo que o sistema registre o autor de cada movimentação, mas não utilize essa informação para excluir automaticamente despesas dos cálculos compartilhados.

# **8. Segurança e funcionamento offline**

Por se tratar de informações financeiras compartilhadas, alguns cuidados são fundamentais.

**Autenticação e autorização:**

- Toda operação deverá verificar a sessão do usuário.
- Toda operação deverá validar a associação ao workspace.
- Permissões deverão ser verificadas no backend.
- Convites deverão possuir tokens únicos e expiração.
- Remoção de um usuário deverá invalidar seu acesso aos dados remotos.

**Dados locais:**

- Não armazenar senhas ou tokens de autenticação no IndexedDB.
- Limpar os dados financeiros locais ao sair da conta, especialmente em dispositivos compartilhados.
- Não permitir que um usuário altere o `workspaceId` de uma operação para acessar outro espaço.
- Manter dados financeiros locais vinculados ao usuário e workspace ativos.
- Oferecer opção de bloquear o acesso local com autenticação adicional.

Uma ressalva importante: IndexedDB não é automaticamente criptografado. Se a aplicação armazenar dados financeiros offline, deve considerar proteção adicional para dispositivos compartilhados e armazenamento local.

# **9. Roadmap atualizado**

Eu dividiria o desenvolvimento em seis etapas.

1. **Fase 1 — Fundação e compartilhamento**

   Prioridade máxima
   - Next.js e MongoDB.
   - Autenticação.
   - Workspaces.
   - Convites e permissões.
   - Categorias e formas de pagamento.
   - Auditoria básica.
2. **Fase 2 — Controle financeiro**
   - CRUD de lançamentos.
   - Controle de pagamentos.
   - Saldo automático e manual.
   - Navegação mensal.
   - Filtros e pesquisa.
3. **Fase 3 — Parcelamentos**
   - Compras parceladas.
   - Geração de parcelas.
   - Controle individual de pagamentos.
   - Cartões de crédito básicos.
   - Visualização de compromissos futuros.
4. **Fase 4 — Orçamento e Dashboard**
   - Planejamento mensal e anual.
   - Orçado versus realizado.
   - Indicadores.
   - Gráficos.
   - Relatórios.
5. **Fase 5 — Offline First**
   - PWA.
   - IndexedDB.
   - Cache local.
   - Fila de operações.
   - Sincronização Push/Pull.
   - Detecção e resolução de conflitos.
6. **Fase 6 — Refinamento**
   - Testes de concorrência.
   - Testes de sincronização.
   - Segurança.
   - Otimização mobile.
   - Gestão avançada de cartões e faturas.

Minha sugestão é não começar pelo offline. Primeiro precisamos ter as operações financeiras funcionando corretamente no servidor. Depois construímos a camada offline sobre essas mesmas operações.

# **10. Critérios adicionais de aceite**

Além dos critérios funcionais anteriores, a nova versão deverá passar pelos seguintes testes:

**Compartilhamento**

- Dois usuários conseguem acessar o mesmo workspace.
- Alterações de um usuário aparecem para o outro.
- Usuários com permissões diferentes possuem acessos diferentes.
- A remoção de um membro não exclui seus lançamentos.
- O histórico identifica quem realizou cada alteração.

**Saldo**

- O saldo inicial é herdado automaticamente.
- O usuário consegue realizar ajustes manuais.
- Ajustes ficam registrados no histórico.
- Alterações retroativas atualizam os meses seguintes.
- Saldo atual e previsto apresentam valores coerentes.

**Parcelamentos**

- Compras geram parcelas automaticamente.
- Parcelas aparecem nos meses correspondentes.
- Cada parcela possui seu próprio status.
- O pagamento de uma parcela não altera as outras.
- Não existe duplicidade de despesas.

**Offline**

- O usuário consegue criar lançamentos sem internet.
- Os dados permanecem disponíveis após fechar e reabrir o aplicativo.
- Operações são sincronizadas após recuperar a conexão.
- Operações duplicadas não geram lançamentos duplicados.
- Conflitos entre usuários são identificados.
- Erros de sincronização podem ser tratados sem perda de dados.

# **11. Minha recomendação final de arquitetura**

# **Arquitetura recomendada**

Aprovada para iniciar o desenvolvimento

**Frontend**

Next.js + TypeScript + Tailwind + shadcn/ui

**Backend**

Next.js Route Handlers + Mongoose

**Persistência**

MongoDB Atlas

**Offline**

PWA + Dexie + IndexedDB

**Segurança**

Auth.js + RBAC + Audit Logs

**Estado**

Zustand + sincronização modular

**Três decisões técnicas que eu manteria como obrigatórias:**

1. **Workspace como entidade central:** não vincular lançamentos diretamente aos usuários. Isso evita uma refatoração grande quando o compartilhamento crescer.
2. **Transações financeiras como fonte da verdade:** saldos, gráficos e relatórios devem ser derivados dos registros financeiros, não de valores duplicados armazenados em vários lugares.
3. **Sincronização como módulo independente:** não misturar lógica offline com regras financeiras. Isso facilitará manutenção, testes e futuras expansões.

## **12. Próximo passo: transformar os requisitos em tarefas de desenvolvimento**

A documentação já está suficientemente definida para iniciar a etapa de engenharia.

Eu seguiria com a criação de três artefatos:

- **PRD técnico:** requisitos consolidados, regras de negócio e critérios de aceite.
- **Database Design:** schemas Mongoose, relacionamentos, índices e exemplos de documentos.
- **Plano de implementação:** tarefas organizadas em épicos e histórias de usuário, com dependências e ordem de execução.

Minha recomendação é começar pelo Database Design e pelo contrato da API de sincronização, pois são as duas partes que mais influenciam as decisões estruturais do projeto.