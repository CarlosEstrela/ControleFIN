import { localDb, LocalBalanceSnapshot, LocalCategory, LocalTransaction, SyncQueueItem } from "@/infrastructure/offline/local-db";

type NewOfflineTransaction = Omit<LocalTransaction, "version" | "updatedAt">;

export async function saveOfflineTransaction(transaction: NewOfflineTransaction, operationId = crypto.randomUUID()) {
  const createdAt = new Date().toISOString();
  const queueItem: SyncQueueItem = {
    id: operationId,
    workspaceId: transaction.workspaceId,
    entity: "transaction",
    entityId: transaction.id,
    operation: "create",
    payload: {
      description: transaction.description,
      details: transaction.details,
      amount: transaction.amount,
      type: transaction.type,
      categoryId: transaction.categoryId,
      creditCardId: transaction.creditCardId,
      status: transaction.status,
      transactionDate: transaction.transactionDate,
      dueDate: transaction.dueDate,
      paidAt: transaction.paidAt,
    },
    createdAt,
    status: "pending",
    retryCount: 0,
  };
  await localDb.transaction("rw", localDb.transactions, localDb.syncQueue, async () => {
    await localDb.transactions.put({ ...transaction, version: 1, updatedAt: createdAt });
    await localDb.syncQueue.put(queueItem);
  });
}

export async function saveOfflineInstallments(input: {
  workspaceId: string;
  description: string;
  details?: string;
  totalAmount: number;
  totalInstallments: number;
  purchaseDate: string;
  firstDueDate: string;
  categoryId?: string;
  creditCardId?: string;
}, groupId = crypto.randomUUID(), operationId = crypto.randomUUID()) {
  const baseAmount = Math.floor(input.totalAmount / input.totalInstallments);
  const remainder = input.totalAmount % input.totalInstallments;
  const firstDate = new Date(input.firstDueDate);
  const now = new Date().toISOString();
  const transactions: LocalTransaction[] = Array.from({ length: input.totalInstallments }, (_, index) => {
    const day = firstDate.getUTCDate();
    const dueDate = new Date(Date.UTC(firstDate.getUTCFullYear(), firstDate.getUTCMonth() + index, 1));
    const lastDay = new Date(Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth() + 1, 0)).getUTCDate();
    dueDate.setUTCDate(Math.min(day, lastDay));
    const dueDateIso = dueDate.toISOString();
    return {
      id: crypto.randomUUID(),
      workspaceId: input.workspaceId,
      description: `${input.description} (${index + 1}/${input.totalInstallments})`,
      details: input.details,
      amount: baseAmount + (index < remainder ? 1 : 0),
      type: "expense",
      categoryId: input.categoryId,
      creditCardId: input.creditCardId,
      status: "pending",
      transactionDate: dueDateIso,
      dueDate: dueDateIso,
      version: 1,
      updatedAt: now,
    };
  });
  const queueItem: SyncQueueItem = {
    id: operationId,
    workspaceId: input.workspaceId,
    entity: "installmentGroup",
    entityId: groupId,
    operation: "create",
    payload: {
      ...input,
      installmentIds: transactions.map((item) => item.id),
    },
    createdAt: now,
    status: "pending",
    retryCount: 0,
  };
  await localDb.transaction("rw", localDb.transactions, localDb.syncQueue, async () => {
    await localDb.transactions.bulkPut(transactions);
    await localDb.syncQueue.put(queueItem);
  });
  return { transactions, groupId, operationId };
}

export async function getCachedTransactions(workspaceId: string) {
  return localDb.transactions.where("workspaceId").equals(workspaceId).toArray();
}

export async function cacheBalanceSnapshot(snapshot: LocalBalanceSnapshot) {
  await localDb.balances.put(snapshot);
}

export async function getCachedBalanceSnapshot(workspaceId: string, month: string) {
  return localDb.balances.get(`${workspaceId}:${month}`);
}

export async function cacheTransactions(transactions: LocalTransaction[], workspaceId = transactions[0]?.workspaceId) {
  if (!workspaceId) return;
  await localDb.transaction("rw", localDb.transactions, localDb.syncQueue, async () => {
    const [cached, queued] = await Promise.all([
      localDb.transactions.where("workspaceId").equals(workspaceId).toArray(),
      localDb.syncQueue.where("workspaceId").equals(workspaceId).toArray(),
    ]);
    const serverIds = new Set(transactions.map((transaction) => transaction.id));
    const pendingIds = new Set(
      queued
        .filter((item) => item.operation !== "delete")
        .map((item) => item.entityId),
    );
    const deletedIds = new Set(queued.filter((item) => item.operation === "delete").map((item) => item.entityId));
    const staleIds = cached
      .filter((transaction) => !serverIds.has(transaction.id) && (!pendingIds.has(transaction.id) || deletedIds.has(transaction.id)))
      .map((transaction) => transaction.id);
    if (staleIds.length > 0) await localDb.transactions.bulkDelete(staleIds);
    await localDb.transactions.bulkPut(transactions);
  });
}

export async function cacheCategories(categories: LocalCategory[]) {
  if (categories.length === 0) return;
  await localDb.categories.bulkPut(categories);
}

export async function getCachedCategories(workspaceId: string) {
  return localDb.categories.where("workspaceId").equals(workspaceId).toArray();
}

export async function saveOfflineUpdate(
  transaction: LocalTransaction,
  baseVersion: number,
  patch: Partial<Omit<LocalTransaction, "categoryId" | "creditCardId">> & { categoryId?: string | null; creditCardId?: string | null },
) {
  const operationId = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const updated: LocalTransaction = {
    ...transaction,
    ...patch,
    categoryId: patch.categoryId === null ? undefined : patch.categoryId ?? transaction.categoryId,
    creditCardId: patch.creditCardId === null ? undefined : patch.creditCardId ?? transaction.creditCardId,
    updatedAt: createdAt,
  };
  const payload: Record<string, unknown> = {};
  for (const key of ["description", "details", "amount", "type", "categoryId", "creditCardId", "status", "transactionDate", "dueDate", "paidAt"] as const) {
    if (patch[key] !== undefined) payload[key] = patch[key];
  }
  const queueItem: SyncQueueItem = {
    id: operationId,
    workspaceId: transaction.workspaceId,
    entity: "transaction",
    entityId: transaction.id,
    operation: "update",
    baseVersion,
    payload,
    createdAt,
    status: "pending",
    retryCount: 0,
  };
  await localDb.transaction("rw", localDb.transactions, localDb.syncQueue, async () => {
    await localDb.transactions.put(updated);
    await localDb.syncQueue.put(queueItem);
  });
  return updated;
}

export async function saveOfflineDelete(transaction: LocalTransaction, baseVersion: number) {
  const operationId = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  await localDb.transaction("rw", localDb.transactions, localDb.syncQueue, async () => {
    const queued = await localDb.syncQueue
      .where("workspaceId")
      .equals(transaction.workspaceId)
      .filter((item) => item.entity === "transaction" && item.entityId === transaction.id && item.status === "pending")
      .toArray();
    const pendingCreate = queued.find((item) => item.operation === "create");

    if (pendingCreate) {
      await localDb.syncQueue.bulkDelete(queued.map((item) => item.id));
    } else {
      const pendingUpdates = queued.filter((item) => item.operation === "update");
      await localDb.syncQueue.bulkDelete(pendingUpdates.map((item) => item.id));
      await localDb.syncQueue.put({
        id: operationId,
        workspaceId: transaction.workspaceId,
        entity: "transaction",
        entityId: transaction.id,
        operation: "delete",
        baseVersion,
        payload: {},
        createdAt,
        status: "pending",
        retryCount: 0,
      });
    }
    await localDb.transactions.delete(transaction.id);
  });
}

export async function flushWorkspaceQueue(workspaceId: string) {
  const queue = await localDb.syncQueue
    .where("workspaceId")
    .equals(workspaceId)
    .filter((item) => item.status === "pending")
    .sortBy("createdAt");
  if (queue.length === 0) return { synced: 0, conflicts: 0 };

  await localDb.syncQueue.bulkPut(queue.map((item) => ({ ...item, status: "syncing" as const })));
  try {
    const response = await fetch("/api/sync/push", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workspaceId,
        operations: queue.map((item) => ({
          id: item.id,
          entity: item.entity,
          entityId: item.entityId,
          operation: item.operation,
          payload: item.payload,
          baseVersion: item.baseVersion ?? null,
        })),
      }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Falha ao sincronizar operações");
    const results = data.results as Array<{ id: string; result: "success" | "conflict" | "rejected" | "error"; message?: string }>;
    let synced = 0;
    let conflicts = 0;
    for (const item of queue) {
      const result = results.find((entry) => entry.id === item.id);
      if (result?.result === "success") {
        await localDb.syncQueue.delete(item.id);
        synced += 1;
      } else {
        await localDb.syncQueue.put({
          ...item,
          status: result?.result === "error" ? "pending" : "error",
          retryCount: item.retryCount + 1,
          payload: { ...item.payload, syncError: result?.message ?? "Operação sem confirmação do servidor" },
        });
        if (result?.result === "conflict" || result?.result === "rejected") conflicts += 1;
      }
    }
    return { synced, conflicts };
  } catch (error) {
    await localDb.syncQueue.bulkPut(queue.map((item) => ({
      ...item,
      status: "pending",
      retryCount: item.retryCount + 1,
      payload: { ...item.payload, syncError: error instanceof Error ? error.message : "Falha de conexão" },
    })));
    throw error;
  }
}
