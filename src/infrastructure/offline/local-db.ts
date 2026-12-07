import Dexie, { Table } from "dexie";

export interface LocalTransaction {
  id: string;
  workspaceId: string;
  description: string;
  details?: string;
  amount: number;
  type: "income" | "expense" | "investment";
  categoryId?: string;
  creditCardId?: string;
  status: "paid" | "pending" | "cancelled";
  transactionDate: string;
  dueDate?: string;
  paidAt?: string;
  version: number;
  updatedAt: string;
}

export interface LocalCategory {
  id: string;
  workspaceId: string;
  name: string;
  type: "income" | "expense" | "investment";
}

export interface LocalBalanceSnapshot {
  id: string;
  workspaceId: string;
  month: string;
  openingBalance: number;
  balanceVersion: number;
}

export interface SyncQueueItem {
  id: string;
  workspaceId: string;
  entity: string;
  entityId: string;
  operation: "create" | "update" | "delete";
  baseVersion?: number | null;
  payload: Record<string, unknown>;
  createdAt: string;
  status: "pending" | "syncing" | "synced" | "error";
  retryCount: number;
}

export class FinanceDatabase extends Dexie {
  transactions!: Table<LocalTransaction, string>;
  categories!: Table<LocalCategory, string>;
  balances!: Table<LocalBalanceSnapshot, string>;
  syncQueue!: Table<SyncQueueItem, string>;
  constructor() {
    super("shared-finance");
    this.version(1).stores({ transactions: "id, workspaceId, transactionDate, status", syncQueue: "id, workspaceId, status, createdAt" });
    this.version(2).stores({ transactions: "id, workspaceId, transactionDate, status", categories: "id, workspaceId, type", syncQueue: "id, workspaceId, status, createdAt" });
    this.version(3).stores({ transactions: "id, workspaceId, transactionDate, status", categories: "id, workspaceId, type", balances: "id, workspaceId, month", syncQueue: "id, workspaceId, status, createdAt" });
  }
}

export const localDb = new FinanceDatabase();
