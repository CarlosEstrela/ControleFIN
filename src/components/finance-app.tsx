"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { signOut } from "next-auth/react";
import {
  cacheCategories,
  cacheBalanceSnapshot,
  cacheTransactions,
  flushWorkspaceQueue,
  getCachedCategories,
  getCachedBalanceSnapshot,
  getCachedTransactions,
  saveOfflineInstallments,
  saveOfflineDelete,
  saveOfflineTransaction,
  saveOfflineUpdate,
} from "@/infrastructure/offline/sync-queue";
import { localDb, LocalTransaction } from "@/infrastructure/offline/local-db";
import { CurrencyInput, parseBRLToCents } from "@/components/currency-input";
import { firstInstallmentDueDate } from "@/lib/card-invoices";
import { createUuid } from "@/lib/uuid";

type Workspace = { _id: string; name: string };
type Category = { _id: string; name: string; type: "income" | "expense" | "investment" };
type CreditCard = { _id: string; name: string; limit: number; closingDay: number; dueDay: number };
type CardInvoice = {
  id: string;
  cardId: string;
  cardName: string;
  periodStart: string;
  periodEnd: string;
  dueDate: string;
  status: "pending" | "paid";
  paidAt?: string;
  total: number;
  purchases: Transaction[];
};
type MonthlyEntry = { kind: "transaction"; transaction: Transaction } | { kind: "invoice"; invoice: CardInvoice };
type Transaction = {
  _id: string;
  description: string;
  details?: string;
  amount: number;
  type: "income" | "expense" | "investment";
  categoryId?: string;
  creditCardId?: string;
  workspaceId: string;
  status: "paid" | "pending" | "cancelled";
  transactionDate: string;
  dueDate?: string;
  paidAt?: string;
  version: number;
  installmentNumber?: number;
  recurringNumber?: number;
};
type Balance = {
  openingBalance: number;
  currentBalance: number;
  predictedBalance: number;
  paidIncome: number;
  paidExpense: number;
  paidInvestment: number;
  pendingIncome: number;
  pendingExpense: number;
  pendingInvestment: number;
  balanceVersion: number;
};

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function formatDate(value?: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(new Date(value));
}

function dateInputValue(value?: string) {
  if (!value) return "";
  return value.slice(0, 10);
}

function cardInstallmentDueDate(card: CreditCard | undefined, purchaseDate: string) {
  if (!card || !/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate)) return "";
  const parsedDate = new Date(`${purchaseDate}T12:00:00.000Z`);
  if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== purchaseDate) return "";
  return firstInstallmentDueDate(card, parsedDate).toISOString().slice(0, 10);
}

function CardInvoiceEntry({
  invoice,
  view,
  onSetPaid,
  onEditPurchase,
  onDeletePurchase,
  deletingTransactionId,
}: {
  invoice: CardInvoice;
  view: "dashboard" | "transactions";
  onSetPaid: (invoice: CardInvoice) => void;
  onEditPurchase: (purchase: Transaction) => void;
  onDeletePurchase: (purchase: Transaction) => void;
  deletingTransactionId: string;
}) {
  return (
    <details className="group min-w-0 overflow-hidden rounded-2xl border border-indigo-300/25 bg-gradient-to-br from-indigo-500/[0.13] via-slate-900 to-sky-500/[0.08] shadow-lg shadow-indigo-950/20 transition duration-200 hover:-translate-y-0.5 hover:border-indigo-200/40 hover:shadow-indigo-950/40">
      <summary className="relative cursor-pointer list-none p-3.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 sm:p-4 [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="pointer-events-none absolute -right-7 -top-10 h-32 w-32 rounded-full bg-sky-400/10 blur-2xl" />
        <span className="relative flex items-start justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2.5">
            <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-200/10 bg-sky-300/10 text-sky-200">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-5 w-5">
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <path d="M3 10h18M7 15h3" strokeLinecap="round" />
              </svg>
            </span>
            <span className="min-w-0">
              <span className="block text-[11px] font-semibold uppercase tracking-[0.16em] text-sky-200/70">Fatura do cartão</span>
              <span className="mt-0.5 block break-words text-base font-semibold leading-snug text-white">{invoice.cardName}</span>
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <span className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide ${invoice.status === "paid" ? "border-emerald-300/20 bg-emerald-300/10 text-emerald-200" : "border-amber-300/20 bg-amber-300/10 text-amber-100"}`}>
              {invoice.status === "paid" ? "Paga" : "Em aberto"}
            </span>
            <span aria-hidden="true" className="text-slate-400 transition-transform group-open:rotate-180">⌄</span>
          </span>
        </span>
        <span className="relative mt-4 flex flex-wrap items-end justify-between gap-3">
          <span>
            <span className="block text-xs text-slate-400">Valor total</span>
            <span className="mt-1 block text-xl font-bold tracking-tight text-white sm:text-2xl">{currency.format(invoice.total / 100)}</span>
          </span>
          <span className="rounded-lg border border-white/10 bg-slate-950/40 px-2.5 py-1.5 text-right">
            <span className="block text-[10px] uppercase tracking-wide text-slate-500">Vencimento</span>
            <span className="mt-0.5 block text-sm font-semibold text-slate-100">{formatDate(invoice.dueDate)}</span>
          </span>
        </span>
        <span className="relative mt-3 flex items-center justify-between border-t border-white/[0.08] pt-2.5 text-xs text-slate-400">
          <span>{invoice.purchases.length} {invoice.purchases.length === 1 ? "compra" : "compras"} no período</span>
          <span>Ver extrato <span aria-hidden="true" className="text-sky-200">↓</span></span>
        </span>
      </summary>
      <div className="border-t border-indigo-200/10 bg-slate-950/35 px-3.5 pb-3.5 pt-2.5 sm:px-4 sm:pb-4">
        <p className="mb-2 text-xs text-slate-400">Período da fatura <span className="text-slate-200">{formatDate(invoice.periodStart)} – {formatDate(invoice.periodEnd)}</span></p>
        {invoice.purchases.length === 0 ? <p className="py-3 text-sm text-slate-400">Nenhuma compra nesta fatura.</p> : (
          <ul className="divide-y divide-white/10">
            {invoice.purchases.map((purchase) => (
              <li key={purchase._id} className="flex justify-between gap-3 py-3 text-sm">
                <span className="min-w-0">
                  <span className="block break-words">{purchase.description}</span>
                  {purchase.details?.trim() && <span className="mt-1 block whitespace-pre-wrap break-words text-xs text-slate-400">{purchase.details}</span>}
                  <span className="mt-1 block text-xs text-slate-400">
                    {formatDate(purchase.transactionDate)}{purchase.recurringNumber ? " · Recorrente" : ""}{purchase.installmentNumber ? ` · Parcela ${purchase.installmentNumber}` : ""}
                  </span>
                  {view === "transactions" && <span className="mt-2 flex gap-2">
                    <button type="button" onClick={() => onEditPurchase(purchase)} className="rounded border border-white/10 px-2 py-1 text-[11px] text-slate-300 hover:bg-white/10">Editar</button>
                    <button type="button" disabled={deletingTransactionId === purchase._id} onClick={() => onDeletePurchase(purchase)} className="rounded border border-red-400/20 px-2 py-1 text-[11px] text-red-300 hover:bg-red-400/10 disabled:opacity-50">{deletingTransactionId === purchase._id ? "Excluindo..." : "Excluir"}</button>
                  </span>}
                </span>
                <span className="shrink-0">{currency.format(purchase.amount / 100)}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3">
          <span className="text-sm text-slate-300">Total da fatura</span>
          <strong className="text-lg text-white">{currency.format(invoice.total / 100)}</strong>
        </div>
        <button type="button" onClick={() => onSetPaid(invoice)} className="mt-4 rounded-lg border border-emerald-400/20 bg-emerald-400/[0.04] px-3 py-2 text-xs font-medium text-emerald-300 transition hover:bg-emerald-400/10">
          {invoice.status === "paid" ? "Reabrir fatura" : "Marcar fatura como paga"}
        </button>
      </div>
    </details>
  );
}

function summarizeCachedTransactions(transactions: Transaction[], month: string, cachedOpeningBalance?: number): Balance {
  const effectiveDate = (item: Transaction) => item.dueDate ?? item.transactionDate;
  const period = transactions.filter((item) => {
    if (item.status === "cancelled" || item.creditCardId) return false;
    return effectiveDate(item).slice(0, 7) === month;
  });
  const signedAmount = (item: Transaction) => item.type === "income" ? item.amount : -item.amount;
  const historicalPaid = transactions.filter((item) =>
    !item.creditCardId && item.status === "paid" && effectiveDate(item).slice(0, 7) < month,
  );
  const historicalCashFlow = cachedOpeningBalance ?? historicalPaid.reduce((sum, item) => sum + signedAmount(item), 0);
  const paidPeriod = period.filter((item) => item.status === "paid");
  const periodPaidCashFlow = paidPeriod.reduce((sum, item) => sum + signedAmount(item), 0);
  const amountFor = (items: Transaction[], type: Transaction["type"]) => items
    .filter((item) => item.type === type)
    .reduce((sum, item) => sum + item.amount, 0);
  const paidIncome = amountFor(paidPeriod, "income");
  const paidExpense = amountFor(paidPeriod, "expense");
  const paidInvestment = amountFor(paidPeriod, "investment");
  const pendingPeriod = period.filter((item) => item.status === "pending");
  const pendingIncome = amountFor(pendingPeriod, "income");
  const pendingExpense = amountFor(pendingPeriod, "expense");
  const pendingInvestment = amountFor(pendingPeriod, "investment");
  const currentBalance = historicalCashFlow + periodPaidCashFlow;
  return {
    openingBalance: historicalCashFlow,
    currentBalance,
    predictedBalance: currentBalance + pendingIncome - pendingExpense - pendingInvestment,
    paidIncome,
    paidExpense,
    paidInvestment,
    pendingIncome,
    pendingExpense,
    pendingInvestment,
    balanceVersion: 0,
  };
}

async function summarizeWorkspaceCache(workspaceId: string, month: string) {
  const [cachedTransactions, cachedBalance] = await Promise.all([
    getCachedTransactions(workspaceId),
    getCachedBalanceSnapshot(workspaceId, month),
  ]);
  return summarizeCachedTransactions(
    cachedTransactions.map((transaction) => ({ ...transaction, _id: transaction.id })),
    month,
    cachedBalance?.openingBalance,
  );
}

async function responseJson(response: Response) {
  return response.json().catch(() => ({})) as Promise<Record<string, unknown>>;
}

function responseErrorMessage(error: unknown, fallback: string) {
  if (typeof error === "string") return error;
  if (!error || typeof error !== "object") return fallback;

  const validationError = error as { formErrors?: unknown; fieldErrors?: unknown };
  const messages = Array.isArray(validationError.formErrors)
    ? validationError.formErrors.filter((message): message is string => typeof message === "string")
    : [];
  if (validationError.fieldErrors && typeof validationError.fieldErrors === "object") {
    for (const fieldMessages of Object.values(validationError.fieldErrors)) {
      if (Array.isArray(fieldMessages)) {
        messages.push(...fieldMessages.filter((message): message is string => typeof message === "string"));
      }
    }
  }
  return messages.length ? messages.join(" ") : fallback;
}

export function FinanceApp({ view }: { view: "dashboard" | "transactions" }) {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [creditCards, setCreditCards] = useState<CreditCard[]>([]);
  const [invoices, setInvoices] = useState<CardInvoice[]>([]);
  const [balance, setBalance] = useState<Balance | null>(null);
  const [offlineMode, setOfflineMode] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [addOptionsOpen, setAddOptionsOpen] = useState(false);
  const [activeCreateForm, setActiveCreateForm] = useState<"transaction" | "installment" | "recurring" | "balance" | null>(null);
  const [transactionType, setTransactionType] = useState<"income" | "expense" | "investment">("expense");
  const [transactionCardId, setTransactionCardId] = useState("");
  const [installmentCardId, setInstallmentCardId] = useState("");
  const [installmentPurchaseDate, setInstallmentPurchaseDate] = useState("");
  const [installmentFirstDueDate, setInstallmentFirstDueDate] = useState("");
  const [repeatTransaction, setRepeatTransaction] = useState(false);
  const [recurringType, setRecurringType] = useState<"income" | "expense" | "investment">("expense");
  const [editType, setEditType] = useState<Transaction["type"]>("expense");
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const editSectionRef = useRef<HTMLElement | null>(null);
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });
  const initialMonth = useRef(month);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingTransactionId, setDeletingTransactionId] = useState("");
  const [installmentSaving, setInstallmentSaving] = useState(false);
  const [recurringSaving, setRecurringSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const financeLoadRequest = useRef(0);

  useEffect(() => {
    if (!message) return;
    const timeoutId = window.setTimeout(() => setMessage(""), 3000);
    return () => window.clearTimeout(timeoutId);
  }, [message]);

  useEffect(() => {
    if (!editingTransaction) return;
    editSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [editingTransaction]);

  const loadFinance = useCallback(async (id: string, selectedMonth: string) => {
    const requestId = ++financeLoadRequest.current;
    try {
      const [transactionResponse, balanceResponse, categoryResponse, cardResponse, invoiceResponse] = await Promise.all([
        fetch(`/api/transactions?workspaceId=${encodeURIComponent(id)}`),
        fetch(`/api/balances?workspaceId=${encodeURIComponent(id)}&year=${selectedMonth.slice(0, 4)}&month=${Number(selectedMonth.slice(5, 7))}`),
        fetch(`/api/categories?workspaceId=${encodeURIComponent(id)}`),
        fetch(`/api/cards?workspaceId=${encodeURIComponent(id)}`),
        fetch(`/api/cards/invoices?workspaceId=${encodeURIComponent(id)}&year=${selectedMonth.slice(0, 4)}&month=${Number(selectedMonth.slice(5, 7))}`),
      ]);
      const transactionData = await responseJson(transactionResponse);
      const balanceData = await responseJson(balanceResponse);
      const categoryData = await responseJson(categoryResponse);
      const cardData = await responseJson(cardResponse);
      const invoiceData = await responseJson(invoiceResponse);
      if (requestId !== financeLoadRequest.current) return;
      if (!transactionResponse.ok) throw new Error(typeof transactionData.error === "string" ? transactionData.error : "Erro ao carregar lançamentos");
      if (!balanceResponse.ok) throw new Error(typeof balanceData.error === "string" ? balanceData.error : "Erro ao carregar saldo");
      if (!categoryResponse.ok) throw new Error(typeof categoryData.error === "string" ? categoryData.error : "Erro ao carregar categorias");
      if (!cardResponse.ok) throw new Error(typeof cardData.error === "string" ? cardData.error : "Erro ao carregar cartões");
      if (!invoiceResponse.ok) throw new Error(typeof invoiceData.error === "string" ? invoiceData.error : "Erro ao carregar faturas");
      const loadedTransactions = transactionData as unknown as Array<Transaction & { _id: string; updatedAt?: string }>;
      const loadedCategories = categoryData as unknown as Array<Category>;
      const loadedBalance = balanceData as unknown as Balance;
      await cacheTransactions(loadedTransactions.map((item) => ({
        id: item._id,
        workspaceId: id,
        description: item.description,
        details: item.details,
        amount: item.amount,
        type: item.type,
        categoryId: item.categoryId,
        creditCardId: item.creditCardId,
        status: item.status,
        transactionDate: item.transactionDate,
        dueDate: item.dueDate,
        paidAt: item.paidAt,
        version: item.version,
        updatedAt: item.updatedAt ?? new Date().toISOString(),
      })), id);
      await cacheCategories(loadedCategories.map((item) => ({ id: item._id, workspaceId: id, name: item.name, type: item.type })));
      await cacheBalanceSnapshot({
        id: `${id}:${selectedMonth}`,
        workspaceId: id,
        month: selectedMonth,
        openingBalance: loadedBalance.openingBalance,
        balanceVersion: loadedBalance.balanceVersion,
      });
      setTransactions(loadedTransactions);
      setBalance(loadedBalance);
      setCategories(loadedCategories);
      setCreditCards(cardData as unknown as CreditCard[]);
      setInvoices(invoiceData as unknown as CardInvoice[]);
      setOfflineMode(false);
    } catch (cause) {
      if (requestId !== financeLoadRequest.current) return;
      if (!(cause instanceof TypeError)) throw cause;
      const cached = await getCachedTransactions(id);
      if (cached.length === 0) throw cause;
      const cachedBalance = await getCachedBalanceSnapshot(id, selectedMonth);
      const localTransactions = cached.map((item) => ({
        ...item,
        _id: item.id,
      }));
      setTransactions(localTransactions);
      setCreditCards([]);
      setInvoices([]);
      setCategories((await getCachedCategories(id)).map((item) => ({ _id: item.id, name: item.name, type: item.type })));
      setBalance(summarizeCachedTransactions(localTransactions, selectedMonth, cachedBalance?.openingBalance));
      setOfflineMode(true);
      const hasCardCharges = localTransactions.some((item) => item.creditCardId);
      setError(`Offline: exibindo dados salvos. ${hasCardCharges ? "Faturas não são recalculadas sem conexão. " : ""}Ajustes manuais de saldo não estão disponíveis sem conexão.`);
    }
  }, []);

  useEffect(() => {
    void fetch("/api/workspaces")
      .then(async (response) => {
        const data = await responseJson(response);
        if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível carregar os workspaces");
        const items = data as unknown as Workspace[];
        setWorkspaces(items);
        const stored = window.localStorage.getItem("active-workspace");
        const activeId = items.some((workspace) => workspace._id === stored) ? stored! : items[0]?._id ?? "";
        setWorkspaceId(activeId);
        if (activeId) window.localStorage.setItem("active-workspace", activeId);
        if (activeId) {
          try {
            const syncResult = await flushWorkspaceQueue(activeId);
            if (syncResult.conflicts > 0) {
              const cached = await getCachedTransactions(activeId);
              setTransactions(cached.map((item) => ({ ...item, _id: item.id })));
              setCategories((await getCachedCategories(activeId)).map((item) => ({ _id: item.id, name: item.name, type: item.type })));
              setBalance(await summarizeWorkspaceCache(activeId, initialMonth.current));
              setOfflineMode(true);
              setError(`${syncResult.conflicts} alteração(ões) precisam de resolução de conflito. Seus dados locais foram preservados.`);
            } else {
              await loadFinance(activeId, initialMonth.current);
              if (syncResult.synced > 0) await loadFinance(activeId, initialMonth.current);
            }
          } catch {
            setMessage("Há alterações locais aguardando sincronização.");
            try {
              await loadFinance(activeId, initialMonth.current);
            } catch {
              setError("Sem conexão e sem dados financeiros salvos neste dispositivo.");
            }
          }
        } else {
          setTransactions([]);
          setBalance(null);
        }
      })
      .catch(async (cause: unknown) => {
        if (cause instanceof TypeError) {
          const stored = window.localStorage.getItem("active-workspace");
          if (stored) {
            setWorkspaceId(stored);
            setWorkspaces([{ _id: stored, name: "Workspace offline" }]);
            try {
              await loadFinance(stored, initialMonth.current);
              return;
            } catch {
              setError("Sem conexão e sem dados financeiros salvos neste dispositivo.");
              return;
            }
          }
        }
        setError(cause instanceof Error ? cause.message : "Erro ao carregar workspaces");
      })
      .finally(() => {
        setLoading(false);
      });
  }, [loadFinance]);

  useEffect(() => {
    if (!workspaceId) return;
    const disconnected = () => {
      setOfflineMode(true);
      setMessage("Conexão perdida. Novas movimentações serão guardadas neste dispositivo.");
    };
    const synchronize = () => {
      void flushWorkspaceQueue(workspaceId)
        .then(async (result) => {
          if (result.conflicts > 0) {
            setError(`${result.conflicts} alteração(ões) precisam de resolução de conflito. Seus dados locais foram preservados.`);
            return;
          }
          await loadFinance(workspaceId, month);
          setOfflineMode(false);
          if (result.synced > 0) {
            setMessage(`${result.synced} alteração(ões) sincronizada(s).`);
          }
        })
        .catch(() => setMessage("Há alterações locais aguardando sincronização."));
    };
    window.addEventListener("offline", disconnected);
    window.addEventListener("online", synchronize);
    return () => {
      window.removeEventListener("offline", disconnected);
      window.removeEventListener("online", synchronize);
    };
  }, [loadFinance, month, workspaceId]);

  const monthTransactions = useMemo(() => {
    return transactions.filter((item) => {
      if (item.status === "cancelled" || item.creditCardId) return false;
      const date = item.dueDate ?? item.transactionDate;
      return date.slice(0, 7) === month;
    });
  }, [month, transactions]);

  const recentTransactions = useMemo(
    () => [...monthTransactions].sort((a, b) => (b.dueDate ?? b.transactionDate).localeCompare(a.dueDate ?? a.transactionDate)),
    [monthTransactions],
  );
  const monthlyEntries = useMemo<MonthlyEntry[]>(() => [
    ...recentTransactions.map((transaction) => ({ kind: "transaction" as const, transaction })),
    ...invoices.map((invoice) => ({ kind: "invoice" as const, invoice })),
  ].sort((a, b) => {
    const priority = (entry: MonthlyEntry) => {
      if (entry.kind === "invoice") return 0;
      if (entry.transaction.type === "expense") return 1;
      if (entry.transaction.type === "investment") return 2;
      return 3;
    };
    const groupOrder = priority(a) - priority(b);
    if (groupOrder !== 0) return groupOrder;
    const dateOf = (entry: MonthlyEntry) => entry.kind === "invoice" ? entry.invoice.dueDate : entry.transaction.dueDate ?? entry.transaction.transactionDate;
    return dateOf(b).localeCompare(dateOf(a));
  }), [invoices, recentTransactions]);

  async function createTransaction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setError("");
    setMessage("");
    const amount = parseBRLToCents(values.get("amount"));
    if (amount <= 0) {
      setError("Informe um valor maior que zero.");
      return;
    }
    const dateValue = values.get("date");
    if (typeof dateValue !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) {
      setError("Informe uma data válida.");
      return;
    }
    const parsedDate = new Date(`${dateValue}T12:00:00.000Z`);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== dateValue) {
      setError("Informe uma data válida.");
      return;
    }
    setSaving(true);
    const id = createUuid();
    const operationId = createUuid();
    const transactionDate = parsedDate.toISOString();
    const description = String(values.get("description") ?? "");
    const details = String(values.get("details") ?? "").trim() || undefined;
    const type = String(values.get("type")) as Transaction["type"];
    const categoryId = String(values.get("categoryId") ?? "") || undefined;
    const creditCardId = String(values.get("creditCardId") ?? "") || undefined;
    const isRecurring = values.get("recurring") === "on";
    const status = (creditCardId || isRecurring ? "pending" : String(values.get("status"))) as Transaction["status"];
    const paidAt = status === "paid" ? new Date().toISOString() : undefined;
    const localTransaction: LocalTransaction = {
      id,
      workspaceId,
      description,
      details,
      amount,
      type,
      categoryId,
      creditCardId,
      status,
      transactionDate,
      dueDate: transactionDate,
      paidAt,
      version: 1,
      updatedAt: new Date().toISOString(),
    };

    async function queueLocally() {
      if (creditCardId || isRecurring) throw new Error("Conecte-se à internet para criar uma recorrência ou registrar compras no cartão.");
      await saveOfflineTransaction(localTransaction, operationId);
      setTransactions((current) => [...current, { ...localTransaction, _id: id }]);
      setBalance(await summarizeWorkspaceCache(workspaceId, month));
      setOfflineMode(true);
      setMessage("Salvo neste dispositivo. Será sincronizado quando a conexão voltar.");
      form.reset();
      setTransactionCardId("");
      setActiveCreateForm(null);
    }

    try {
      if (!navigator.onLine) {
        await queueLocally();
        return;
      }
      if (isRecurring) {
        const response = await fetch("/api/recurring", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            workspaceId,
            description,
            details,
            amount,
            type,
            categoryId,
            creditCardId,
            frequency: "monthly",
            startDate: transactionDate,
            occurrenceCount: Number(values.get("occurrenceCount")),
          }),
        });
        const data = await responseJson(response);
        if (!response.ok) throw new Error(responseErrorMessage(data.error, "Não foi possível criar a recorrência"));
        form.reset();
        setTransactionCardId("");
        setRepeatTransaction(false);
        setActiveCreateForm(null);
        setMessage(`${String(data.transactionsCreated)} lançamentos mensais criados.`);
        await loadFinance(workspaceId, month);
        return;
      }
      let response: Response;
      try {
        response = await fetch("/api/transactions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id,
            operationId,
          workspaceId,
            description,
            details,
            amount,
            type,
            categoryId,
            creditCardId,
            transactionDate,
            dueDate: transactionDate,
            paidAt,
            status,
          }),
        });
      } catch (cause) {
        if (cause instanceof TypeError) {
          await queueLocally();
          return;
        }
        throw cause;
      }
      const data = await responseJson(response);
      if (!response.ok) throw new Error(responseErrorMessage(data.error, "Não foi possível salvar o lançamento"));
      form.reset();
      setTransactionCardId("");
      setRepeatTransaction(false);
      setActiveCreateForm(null);
      setMessage("Lançamento salvo.");
      await loadFinance(workspaceId, month);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao salvar o lançamento");
    } finally {
      setSaving(false);
    }
  }

  async function markAsPaid(item: Transaction) {
    setError("");
    setMessage("");
    const paidAt = new Date().toISOString();
    try {
      if (!navigator.onLine) {
        const existing = (await getCachedTransactions(workspaceId)).find((transaction) => transaction.id === item._id);
        if (!existing) throw new Error("Este lançamento não está salvo localmente para edição offline.");
        await saveOfflineUpdate(existing, item.version, { status: "paid", paidAt });
        setTransactions((current) => current.map((transaction) => transaction._id === item._id ? { ...transaction, status: "paid", paidAt } : transaction));
        setBalance(await summarizeWorkspaceCache(workspaceId, month));
        setOfflineMode(true);
        setMessage(item.type === "income" ? "Recebimento salvo neste dispositivo e aguardando sincronização." : "Pagamento salvo neste dispositivo e aguardando sincronização.");
        return;
      }
      const response = await fetch(`/api/transactions/${encodeURIComponent(item._id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId,
          baseVersion: item.version,
          status: "paid",
          paidAt,
        }),
      });
      const data = await responseJson(response);
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível atualizar o lançamento");
      setMessage(item.type === "income" ? "Lançamento marcado como recebido." : "Lançamento marcado como pago.");
      await loadFinance(workspaceId, month);
    } catch (cause) {
      if (cause instanceof TypeError) {
        try {
          const existing = (await getCachedTransactions(workspaceId)).find((transaction) => transaction.id === item._id);
          if (!existing) throw new Error("Este lançamento não está salvo localmente para edição offline.");
          await saveOfflineUpdate(existing, item.version, { status: "paid", paidAt });
          setTransactions((current) => current.map((transaction) => transaction._id === item._id ? { ...transaction, status: "paid", paidAt } : transaction));
          setBalance(await summarizeWorkspaceCache(workspaceId, month));
          setOfflineMode(true);
          setMessage(item.type === "income" ? "Recebimento salvo neste dispositivo e aguardando sincronização." : "Pagamento salvo neste dispositivo e aguardando sincronização.");
          return;
        } catch (offlineError) {
          setError(offlineError instanceof Error ? offlineError.message : item.type === "income" ? "Não foi possível salvar o recebimento offline" : "Não foi possível salvar o pagamento offline");
          return;
        }
      }
      setError(cause instanceof Error ? cause.message : "Erro ao atualizar o lançamento");
    }
  }

  async function updateTransaction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingTransaction) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    setSaving(true);
    setError("");
    setMessage("");
    const patch = {
      description: String(values.get("description") ?? "").trim(),
      details: String(values.get("details") ?? "").trim(),
      amount: parseBRLToCents(values.get("amount")),
      type: String(values.get("type")) as Transaction["type"],
      categoryId: String(values.get("categoryId") ?? "") || null,
      creditCardId: String(values.get("creditCardId") ?? "") || null,
      transactionDate: new Date(`${String(values.get("date"))}T12:00:00.000Z`).toISOString(),
      dueDate: new Date(`${String(values.get("date"))}T12:00:00.000Z`).toISOString(),
      status: (editingTransaction.creditCardId ? "pending" : String(values.get("status"))) as Transaction["status"],
      ...(values.get("status") === "paid" && editingTransaction.status !== "paid" ? { paidAt: new Date().toISOString() } : {}),
    };

    try {
      if (!navigator.onLine) {
        const existing = (await getCachedTransactions(workspaceId)).find((transaction) => transaction.id === editingTransaction._id);
        if (!existing) throw new Error("Este lançamento não está salvo localmente para edição offline.");
        await saveOfflineUpdate(existing, editingTransaction.version, patch);
        setTransactions((current) => current.map((transaction) => transaction._id === editingTransaction._id ? { ...transaction, ...patch, categoryId: patch.categoryId ?? undefined, creditCardId: patch.creditCardId ?? undefined } : transaction));
        setBalance(await summarizeWorkspaceCache(workspaceId, month));
        setOfflineMode(true);
        setMessage("Alteração salva neste dispositivo e aguardando sincronização.");
      } else {
        const response = await fetch(`/api/transactions/${encodeURIComponent(editingTransaction._id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ workspaceId, baseVersion: editingTransaction.version, ...patch }),
        });
        const data = await responseJson(response);
        if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível editar o lançamento");
        setMessage("Lançamento atualizado.");
        await loadFinance(workspaceId, month);
      }
      setEditingTransaction(null);
    } catch (cause) {
      if (cause instanceof TypeError) {
        try {
          const existing = (await getCachedTransactions(workspaceId)).find((transaction) => transaction.id === editingTransaction._id);
          if (!existing) throw new Error("Este lançamento não está salvo localmente para edição offline.");
          await saveOfflineUpdate(existing, editingTransaction.version, patch);
          setTransactions((current) => current.map((transaction) => transaction._id === editingTransaction._id ? { ...transaction, ...patch, categoryId: patch.categoryId ?? undefined, creditCardId: patch.creditCardId ?? undefined } : transaction));
          setBalance(await summarizeWorkspaceCache(workspaceId, month));
          setOfflineMode(true);
          setMessage("Alteração salva neste dispositivo e aguardando sincronização.");
          setEditingTransaction(null);
        } catch (offlineError) {
          setError(offlineError instanceof Error ? offlineError.message : "Não foi possível salvar a alteração offline");
        }
      } else {
        setError(cause instanceof Error ? cause.message : "Erro ao editar o lançamento");
      }
    } finally {
      setSaving(false);
    }
  }

  async function deleteTransaction(item: Transaction) {
    if (!window.confirm(`Mover o lançamento "${item.description}" para a lixeira? Você poderá restaurá-lo em Minha conta.`)) return;
    setDeletingTransactionId(item._id);
    setError("");
    setMessage("");
    try {
      if (!navigator.onLine) {
        const existing = (await getCachedTransactions(workspaceId)).find((transaction) => transaction.id === item._id);
        if (!existing) throw new Error("Este lançamento não está salvo localmente para exclusão offline.");
        await saveOfflineDelete(existing, item.version);
        setTransactions((current) => current.filter((transaction) => transaction._id !== item._id));
        setBalance(await summarizeWorkspaceCache(workspaceId, month));
        setOfflineMode(true);
        setMessage("Lançamento removido deste dispositivo e aguardando sincronização.");
        return;
      }

      let response: Response;
      try {
        response = await fetch(`/api/transactions/${encodeURIComponent(item._id)}`, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ workspaceId, baseVersion: item.version }),
        });
      } catch (cause) {
        if (!(cause instanceof TypeError)) throw cause;
        const existing = (await getCachedTransactions(workspaceId)).find((transaction) => transaction.id === item._id);
        if (!existing) throw new Error("Este lançamento não está salvo localmente para exclusão offline.");
        await saveOfflineDelete(existing, item.version);
        setTransactions((current) => current.filter((transaction) => transaction._id !== item._id));
        setBalance(await summarizeWorkspaceCache(workspaceId, month));
        setOfflineMode(true);
        setMessage("Lançamento removido deste dispositivo e aguardando sincronização.");
        return;
      }

      const data = await responseJson(response);
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível excluir o lançamento");
      setTransactions((current) => current.filter((transaction) => transaction._id !== item._id));
      setMessage("Lançamento excluído.");
      await loadFinance(workspaceId, month);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao excluir o lançamento");
    } finally {
      setDeletingTransactionId("");
    }
  }

  function resetInstallmentForm() {
    setInstallmentCardId("");
    setInstallmentPurchaseDate("");
    setInstallmentFirstDueDate("");
  }

  async function createInstallments(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setError("");
    setMessage("");
    const purchaseDateValue = values.get("purchaseDate");
    const firstDueDateValue = values.get("firstDueDate");
    const creditCardId = String(values.get("creditCardId") ?? "") || undefined;
    const purchaseDateText = typeof purchaseDateValue === "string" ? purchaseDateValue : "";
    const firstDueDateText = typeof firstDueDateValue === "string" ? firstDueDateValue : "";
    const purchaseDate = new Date(`${purchaseDateText}T12:00:00.000Z`);
    const manualFirstDueDate = new Date(`${firstDueDateText}T12:00:00.000Z`);
    const validDate = (value: string, date: Date) =>
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      !Number.isNaN(date.getTime()) &&
      date.toISOString().slice(0, 10) === value;
    if (!validDate(purchaseDateText, purchaseDate)) {
      setError("Informe uma data de compra válida.");
      return;
    }
    if (!creditCardId && !validDate(firstDueDateText, manualFirstDueDate)) {
      setError("Informe uma data de vencimento válida para a primeira parcela.");
      return;
    }
    const selectedCard = creditCards.find((card) => card._id === creditCardId);
    if (creditCardId && !selectedCard) {
      setError("O cartão selecionado não está disponível. Atualize a página e tente novamente.");
      return;
    }
    setInstallmentSaving(true);
    const groupId = createUuid();
    const operationId = createUuid();
    const firstDueDate = selectedCard
      ? firstInstallmentDueDate(selectedCard, purchaseDate)
      : manualFirstDueDate;
    const input = {
      workspaceId,
      description: String(values.get("description") ?? ""),
      details: String(values.get("details") ?? "").trim() || undefined,
      totalAmount: parseBRLToCents(values.get("totalAmount")),
      totalInstallments: Number(values.get("totalInstallments")),
      purchaseDate: purchaseDate.toISOString(),
      firstDueDate: firstDueDate.toISOString(),
      categoryId: String(values.get("categoryId") ?? "") || undefined,
      creditCardId,
    };

    async function queueLocally() {
      if (input.creditCardId) throw new Error("Conecte-se à internet para registrar parcelamentos no cartão e atualizar as faturas.");
      const saved = await saveOfflineInstallments(input, groupId, operationId);
      setTransactions((current) => [...current, ...saved.transactions.map((transaction) => ({ ...transaction, _id: transaction.id }))]);
      setBalance(await summarizeWorkspaceCache(workspaceId, month));
      setOfflineMode(true);
      setMessage(`${saved.transactions.length} parcelas salvas neste dispositivo e aguardando sincronização.`);
      form.reset();
      resetInstallmentForm();
      setActiveCreateForm(null);
    }

    try {
      if (!navigator.onLine) {
        await queueLocally();
        return;
      }
      let response: Response;
      try {
        response = await fetch("/api/installments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...input, id: groupId, operationId }),
        });
      } catch (cause) {
        if (cause instanceof TypeError) {
          await queueLocally();
          return;
        }
        throw cause;
      }
      const data = await responseJson(response);
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível gerar as parcelas");
      form.reset();
      resetInstallmentForm();
      setActiveCreateForm(null);
      setMessage(`${String(data.installmentsCreated)} parcelas criadas.`);
      await loadFinance(workspaceId, month);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao criar parcelamento");
    } finally {
      setInstallmentSaving(false);
    }
  }

  async function createRecurring(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setRecurringSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/recurring", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId,
          description: String(values.get("description") ?? ""),
          details: String(values.get("details") ?? "").trim() || undefined,
          amount: parseBRLToCents(values.get("amount")),
          type: values.get("type"),
          categoryId: String(values.get("categoryId") ?? "") || undefined,
          creditCardId: String(values.get("creditCardId") ?? "") || undefined,
          frequency: values.get("frequency"),
          startDate: new Date(`${String(values.get("startDate"))}T12:00:00.000Z`).toISOString(),
          occurrenceCount: Number(values.get("occurrenceCount")),
        }),
      });
      const data = await responseJson(response);
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível criar o lançamento recorrente");
      form.reset();
      setRecurringType("expense");
      setActiveCreateForm(null);
      setMessage(`${String(data.transactionsCreated)} lançamentos recorrentes criados.`);
      await loadFinance(workspaceId, month);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao criar recorrência");
    } finally {
      setRecurringSaving(false);
    }
  }

  async function updateInvoiceStatus(invoice: CardInvoice) {
    setError("");
    try {
      const response = await fetch("/api/cards/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId,
          cardId: invoice.cardId,
          periodEnd: dateInputValue(invoice.periodEnd),
          status: invoice.status === "paid" ? "pending" : "paid",
        }),
      });
      const data = await responseJson(response);
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível atualizar a fatura");
      setMessage(invoice.status === "paid" ? "Fatura reaberta." : "Fatura marcada como paga.");
      await loadFinance(workspaceId, month);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao atualizar fatura");
    }
  }

  async function saveBalanceAdjustment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/balances/adjustments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId,
          year: Number(month.slice(0, 4)),
          month: Number(month.slice(5, 7)),
          amount: parseBRLToCents(values.get("amount")),
          baseVersion: balance?.balanceVersion ?? 0,
        }),
      });
      const data = await responseJson(response);
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível ajustar o saldo");
      await loadFinance(workspaceId, month);
      form.reset();
      setActiveCreateForm(null);
      setMessage("Ajuste de saldo registrado.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao ajustar o saldo");
    } finally {
      setSaving(false);
    }
  }

  function changeMonth(offset: number) {
    const date = new Date(`${month}-01T12:00:00`);
    date.setMonth(date.getMonth() + offset);
    const nextMonth = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    setLoading(true);
    setError("");
    setMonth(nextMonth);
    if (workspaceId) void loadFinance(workspaceId, nextMonth)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Erro ao carregar dados financeiros"))
      .finally(() => setLoading(false));
  }

  function selectMonth(nextMonth: string) {
    setMonth(nextMonth);
    setLoading(true);
    setError("");
    if (workspaceId) void loadFinance(workspaceId, nextMonth)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Erro ao carregar dados financeiros"))
      .finally(() => setLoading(false));
  }

  function selectWorkspace(nextWorkspaceId: string) {
    setTransactionCardId("");
    setRepeatTransaction(false);
    setWorkspaceId(nextWorkspaceId);
    window.localStorage.setItem("active-workspace", nextWorkspaceId);
    setLoading(true);
    setError("");
    void loadFinance(nextWorkspaceId, month)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Erro ao carregar dados financeiros"))
      .finally(() => setLoading(false));
  }

  async function leaveAccount() {
    try {
      await localDb.delete();
      await signOut({ redirectTo: "/login" });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível limpar os dados locais");
    }
  }

  const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(new Date(`${month}-01T12:00:00`));

  return (
    <main className="min-h-screen w-full min-w-0 bg-slate-950 text-white">
      <nav className="border-b border-white/10 px-4 py-4 sm:flex sm:flex-wrap sm:items-center sm:justify-between sm:gap-4 sm:px-6">
        <div className="flex items-center justify-between gap-3">
          <a href="/dashboard" className="font-semibold">Financeira Compartilhada</a>
          <button
            type="button"
            className="rounded-lg border border-white/10 p-2 text-slate-300 hover:bg-white/10 sm:hidden"
            aria-label={mobileMenuOpen ? "Fechar menu" : "Abrir menu"}
            aria-expanded={mobileMenuOpen}
            aria-controls="primary-navigation"
            onClick={() => setMobileMenuOpen((open) => !open)}
          >
            {mobileMenuOpen ? (
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
                <path strokeLinecap="round" d="m6 6 12 12M18 6 6 18" />
              </svg>
            ) : (
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
                <path strokeLinecap="round" d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            )}
          </button>
        </div>
        <div id="primary-navigation" className={`${mobileMenuOpen ? "flex" : "hidden"} mt-3 min-w-0 flex-col items-stretch gap-3 sm:mt-0 sm:flex sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 sm:gap-y-2`}>
          {workspaces.length > 0 && (
            <select aria-label="Workspace ativo" value={workspaceId} onChange={(event) => selectWorkspace(event.target.value)} className="max-w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-sm">
              {workspaces.map((workspace) => <option key={workspace._id} value={workspace._id}>{workspace.name}</option>)}
            </select>
          )}
          <a href="/dashboard" onClick={() => setMobileMenuOpen(false)} aria-current={view === "dashboard" ? "page" : undefined} className={`text-sm hover:text-white ${view === "dashboard" ? "text-emerald-400" : "text-slate-400"}`}>Dashboard</a>
          <a href="/transactions" onClick={() => setMobileMenuOpen(false)} aria-current={view === "transactions" ? "page" : undefined} className={`text-sm hover:text-white ${view === "transactions" ? "text-emerald-400" : "text-slate-400"}`}>Lançamentos</a>
          <a href="/cards" onClick={() => setMobileMenuOpen(false)} className="text-sm text-slate-400 hover:text-white">Cartões</a>
          <a href="/budgets" onClick={() => setMobileMenuOpen(false)} className="text-sm text-slate-400 hover:text-white">Orçamentos</a>
          <a href="/workspaces" onClick={() => setMobileMenuOpen(false)} className="text-sm text-slate-400 hover:text-white">Workspaces</a>
          <a href="/categories" onClick={() => setMobileMenuOpen(false)} className="text-sm text-slate-400 hover:text-white">Categorias</a>
          <a href="/profile" onClick={() => setMobileMenuOpen(false)} className="text-sm text-slate-400 hover:text-white">Minha conta</a>
          <span className={`rounded-full px-2.5 py-1 text-xs ${offlineMode ? "bg-amber-400/10 text-amber-300" : "bg-emerald-400/10 text-emerald-300"}`}>{offlineMode ? "Offline · Local" : "Sincronizado"}</span>
          <button type="button" onClick={() => void leaveAccount()} className="text-sm text-slate-400 hover:text-white">Sair</button>
        </div>
      </nav>

      <div className="mx-auto w-full min-w-0 max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm capitalize text-emerald-400">{monthLabel}</p>
            <h1 className="mt-1 text-3xl font-bold">{view === "dashboard" ? "Resumo financeiro" : "Lançamentos"}</h1>
          </div>
          <div className="flex max-w-full flex-wrap items-center gap-2">
            <button type="button" aria-label="Mês anterior" onClick={() => changeMonth(-1)} className="rounded-lg border border-white/10 px-3 py-2 hover:bg-white/5">←</button>
            <input aria-label="Selecionar mês" type="month" value={month} onChange={(event) => selectMonth(event.target.value)} className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-sm text-white" />
            <button type="button" aria-label="Próximo mês" onClick={() => changeMonth(1)} className="rounded-lg border border-white/10 px-3 py-2 hover:bg-white/5">→</button>
            {view === "transactions" && (
              <div className="relative">
                <button
                  type="button"
                  aria-label="Adicionar lançamento"
                  aria-haspopup="menu"
                  aria-expanded={addOptionsOpen}
                  onClick={() => setAddOptionsOpen((open) => !open)}
                  className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500 text-2xl font-medium leading-none text-emerald-950 hover:bg-emerald-400"
                >
                  +
                </button>
                {addOptionsOpen && (
                  <div role="menu" aria-label="Opções para adicionar" className="absolute right-0 z-20 mt-2 grid min-w-52 gap-1 rounded-xl border border-white/10 bg-slate-900 p-2 shadow-xl">
                    {([
                      ["transaction", "Lançamento"],
                      ["installment", "Compra parcelada"],
                      ["recurring", "Lançamento recorrente"],
                      ["balance", "Ajuste manual de saldo"],
                    ] as const).map(([formType, label]) => (
                      <button
                        key={formType}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setActiveCreateForm(formType);
                          setAddOptionsOpen(false);
                        }}
                        className="rounded-lg px-3 py-2 text-left text-sm text-slate-200 hover:bg-white/10"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {error && <p role="alert" className="mt-5 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}
        {message && <p role="status" className="mt-5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">{message}</p>}

        {!loading && workspaces.length === 0 ? (
          <section className="mt-8 rounded-2xl border border-white/10 bg-white/5 p-7">
            <h2 className="text-xl font-semibold">Comece criando um workspace</h2>
            <p className="mt-2 text-sm text-slate-400">Workspaces guardam os dados compartilhados da sua casa, equipe ou projeto.</p>
            <a href="/workspaces" className="mt-5 inline-block rounded-lg bg-emerald-500 px-4 py-2 font-semibold text-emerald-950">Criar workspace</a>
          </section>
        ) : (
          <div className="flex flex-col">
            <div className="mt-5 grid grid-cols-2 gap-3 sm:mt-7 sm:gap-4 lg:grid-cols-4">
              {[
                ["Saldo atual", balance?.currentBalance ?? 0],
                ["Saldo previsto", balance?.predictedBalance ?? 0],
                ["Receitas recebidas", balance?.paidIncome ?? 0],
                ["Despesas pagas", balance?.paidExpense ?? 0],
              ].map(([label, amount]) => (
                <section key={String(label)} className="min-w-0 rounded-xl border border-white/10 bg-white/5 p-3 sm:rounded-2xl sm:p-5">
                  <p className="truncate text-xs text-slate-400 sm:text-sm">{label}</p>
                  <p className="mt-2 break-words text-base font-semibold leading-tight tracking-tight sm:mt-3 sm:text-2xl">{currency.format(Number(amount) / 100)}</p>
                </section>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:mt-4 sm:gap-4">
              {[
                ["Despesas a pagar", balance?.pendingExpense ?? 0, "text-rose-300"],
                ["Receitas a receber", balance?.pendingIncome ?? 0, "text-emerald-300"],
              ].map(([label, amount, color]) => (
                <section key={String(label)} className="min-w-0 rounded-xl border border-white/10 bg-white/[0.03] p-3 sm:rounded-2xl sm:p-4">
                  <p className="truncate text-xs text-slate-400 sm:text-sm">{label}</p>
                  <p className={`mt-2 break-words text-sm font-semibold leading-tight tracking-tight sm:text-lg ${color}`}>{currency.format(Number(amount) / 100)}</p>
                </section>
              ))}
            </div>

            {view === "transactions" && (
              <div className="order-first">
                {activeCreateForm === "balance" && (
                  <section className="mt-6 rounded-2xl border border-white/10 bg-white/5 p-5 sm:p-6">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="text-lg font-semibold">Ajuste manual de saldo</h2>
                      <button type="button" onClick={() => setActiveCreateForm(null)} className="text-sm text-slate-400 hover:text-white">Fechar</button>
                    </div>
                    <form onSubmit={saveBalanceAdjustment} className="mt-4 flex flex-wrap items-end gap-3">
                      <label className="grid gap-2 text-sm text-slate-300">Ajuste de saldo do mês (R$)
                        <CurrencyInput name="amount" required allowNegative aria-label="Ajuste de saldo em reais" placeholder="0,00" />
                      </label>
                      <button disabled={saving || offlineMode} className="rounded-lg border border-white/10 px-4 py-2.5 text-sm font-medium hover:bg-white/10 disabled:opacity-60">{saving ? "Salvando..." : "Registrar ajuste"}</button>
                      <p className="max-w-md text-xs text-slate-500">Apenas administradores podem registrar ajustes. O valor fica separado das receitas e despesas{offlineMode ? " e exige conexão." : "."}</p>
                    </form>
                  </section>
                )}

                {activeCreateForm === "transaction" && (
                  <section className="mt-6 rounded-2xl border border-white/10 bg-white/5 p-5 sm:p-6">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="text-lg font-semibold">Adicionar lançamento</h2>
                      <button type="button" onClick={() => setActiveCreateForm(null)} className="text-sm text-slate-400 hover:text-white">Fechar</button>
                    </div>
                    <form onSubmit={createTransaction} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                    <input name="description" required minLength={2} placeholder="Descrição" aria-label="Descrição" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm" />
                    <textarea name="details" maxLength={2000} placeholder="Detalhes adicionais (opcional)" aria-label="Detalhes adicionais" className="min-h-20 rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm sm:col-span-2 lg:col-span-5" />
                    <CurrencyInput name="amount" required placeholder="0,00" aria-label="Valor em reais" />
                    <select name="type" aria-label="Tipo" value={transactionType} onChange={(event) => { setTransactionType(event.target.value as "income" | "expense" | "investment"); setTransactionCardId(""); setRepeatTransaction(false); }} className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm">
                      <option value="expense">Despesa</option><option value="income">Receita</option><option value="investment">Investimento</option>
                    </select>
                    <select name="categoryId" aria-label="Categoria" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm">
                      <option value="">Sem categoria</option>
                      {categories.filter((category) => category.type === transactionType).map((category) => <option key={category._id} value={category._id}>{category.name}</option>)}
                    </select>
                    {transactionType === "expense" && creditCards.length > 0 && <select name="creditCardId" aria-label="Cartão de crédito" value={transactionCardId} onChange={(event) => setTransactionCardId(event.target.value)} className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm">
                      <option value="">Sem cartão de crédito</option>{creditCards.map((card) => <option key={card._id} value={card._id}>{card.name}</option>)}
                    </select>}
                    <label className="grid gap-1 text-xs text-slate-400">{transactionType === "expense" && transactionCardId ? "Data da compra" : "Data de vencimento"}<input name="date" required type="date" defaultValue={`${month}-01`} aria-label={transactionType === "expense" && transactionCardId ? "Data da compra" : "Data de vencimento"} className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm text-white" /></label>
                    {transactionType === "expense" && transactionCardId ? <p className="rounded-lg bg-sky-400/5 px-3 py-2.5 text-sm text-sky-200">Esta despesa será cobrada na fatura do cartão.</p> : !repeatTransaction && <select name="status" aria-label="Status" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm">
                      <option value="pending">Pendente</option><option value="paid">{transactionType === "income" ? "Recebido" : "Pago"}</option>
                    </select>}
                    {transactionType === "expense" && <label className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2.5 text-sm text-slate-300">
                      <input name="recurring" type="checkbox" checked={repeatTransaction} onChange={(event) => setRepeatTransaction(event.target.checked)} className="accent-emerald-400" />
                      Repetir mensalmente
                    </label>}
                    {transactionType === "expense" && repeatTransaction && <label className="grid gap-1 text-xs text-slate-400">Quantidade de meses<input name="occurrenceCount" required type="number" min="2" max="120" defaultValue="12" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm text-white" /></label>}
                    <button disabled={saving} className="rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-emerald-950 disabled:opacity-60 sm:col-span-2 lg:col-span-5">{saving ? "Salvando..." : "Salvar lançamento"}</button>
                    </form>
                  </section>
                )}

                {activeCreateForm === "installment" && (
                  <section className="mt-6 rounded-2xl border border-white/10 bg-white/5 p-5 sm:p-6">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="text-lg font-semibold">Criar compra parcelada</h2>
                      <button type="button" onClick={() => { resetInstallmentForm(); setActiveCreateForm(null); }} className="text-sm text-slate-400 hover:text-white">Fechar</button>
                    </div>
                    <form onSubmit={createInstallments} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <input name="description" required minLength={2} placeholder="Descrição da compra" aria-label="Descrição da compra" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm" />
                    <textarea name="details" maxLength={2000} placeholder="Detalhes adicionais (opcional)" aria-label="Detalhes adicionais da compra" className="min-h-20 rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm sm:col-span-2 lg:col-span-4" />
                    <CurrencyInput name="totalAmount" required placeholder="0,00" aria-label="Valor total em reais" />
                    <input name="totalInstallments" required type="number" min="2" max="120" step="1" placeholder="Número de parcelas" aria-label="Número de parcelas" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm" />
                    <input name="purchaseDate" required type="date" value={installmentPurchaseDate} onChange={(event) => {
                      const purchaseDate = event.currentTarget.value;
                      setInstallmentPurchaseDate(purchaseDate);
                      if (installmentCardId) {
                        const card = creditCards.find((item) => item._id === installmentCardId);
                        setInstallmentFirstDueDate(cardInstallmentDueDate(card, purchaseDate));
                      }
                    }} aria-label="Data da compra" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm" />
                    <select name="categoryId" aria-label="Categoria" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm">
                      <option value="">Sem categoria</option>
                      {categories.filter((category) => category.type === "expense").map((category) => <option key={category._id} value={category._id}>{category.name}</option>)}
                    </select>
                    {creditCards.length > 0 && <select name="creditCardId" aria-label="Cartão de crédito" value={installmentCardId} onChange={(event) => {
                      const cardId = event.currentTarget.value;
                      setInstallmentCardId(cardId);
                      const card = creditCards.find((item) => item._id === cardId);
                      setInstallmentFirstDueDate(cardInstallmentDueDate(card, installmentPurchaseDate));
                    }} className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm">
                      <option value="">Sem cartão de crédito</option>{creditCards.map((card) => <option key={card._id} value={card._id}>{card.name}</option>)}
                    </select>}
                    <label className="grid gap-1 text-xs text-slate-400 sm:col-span-2">
                      Vencimento da primeira parcela{installmentCardId ? " (automático pelo cartão)" : ""}
                      <input name={installmentCardId ? undefined : "firstDueDate"} required={!installmentCardId} disabled={Boolean(installmentCardId)} value={installmentFirstDueDate} onChange={(event) => setInstallmentFirstDueDate(event.currentTarget.value)} type="date" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm text-white disabled:opacity-70" />
                    </label>
                    <button disabled={installmentSaving} className="rounded-lg border border-emerald-500/40 px-4 py-2.5 text-sm font-semibold text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-60 lg:col-span-2">{installmentSaving ? "Gerando parcelas..." : "Gerar parcelas"}</button>
                    </form>
                  </section>
                )}

                {activeCreateForm === "recurring" && (
                  <section className="mt-6 rounded-2xl border border-white/10 bg-white/5 p-5 sm:p-6">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="text-lg font-semibold">Criar lançamento recorrente</h2>
                      <button type="button" onClick={() => setActiveCreateForm(null)} className="text-sm text-slate-400 hover:text-white">Fechar</button>
                    </div>
                    <p className="mt-2 text-sm text-slate-400">Gera lançamentos individuais em datas futuras. Cada ocorrência pode ser editada separadamente.</p>
                    <form onSubmit={createRecurring} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <input name="description" required minLength={2} placeholder="Descrição" aria-label="Descrição recorrente" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm" />
                    <textarea name="details" maxLength={2000} placeholder="Detalhes adicionais (opcional)" aria-label="Detalhes adicionais da recorrência" className="min-h-20 rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm sm:col-span-2 lg:col-span-4" />
                    <CurrencyInput name="amount" required placeholder="0,00" aria-label="Valor por ocorrência" />
                    <select name="type" value={recurringType} onChange={(event) => setRecurringType(event.target.value as typeof recurringType)} aria-label="Tipo da recorrência" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm">
                      <option value="expense">Despesa</option><option value="income">Receita</option><option value="investment">Investimento</option>
                    </select>
                    <select name="frequency" aria-label="Frequência" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm">
                      <option value="monthly">Mensal</option><option value="weekly">Semanal</option><option value="yearly">Anual</option>
                    </select>
                    <select name="categoryId" aria-label="Categoria da recorrência" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm">
                      <option value="">Sem categoria</option>
                      {categories.filter((category) => category.type === recurringType).map((category) => <option key={category._id} value={category._id}>{category.name}</option>)}
                    </select>
                    {recurringType === "expense" && creditCards.length > 0 && <select name="creditCardId" aria-label="Cartão de crédito da recorrência" defaultValue="" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm">
                      <option value="">Sem cartão de crédito</option>{creditCards.map((card) => <option key={card._id} value={card._id}>{card.name}</option>)}
                    </select>}
                    <label className="grid gap-1 text-xs text-slate-400">Primeiro lançamento<input name="startDate" required type="date" defaultValue={`${month}-01`} className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm text-white" /></label>
                    <label className="grid gap-1 text-xs text-slate-400">Quantidade de ocorrências<input name="occurrenceCount" required type="number" min="2" max="120" defaultValue="12" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm text-white" /></label>
                    <button disabled={recurringSaving} className="rounded-lg border border-emerald-500/40 px-4 py-2.5 text-sm font-semibold text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-60">{recurringSaving ? "Criando..." : "Criar recorrência"}</button>
                    </form>
                  </section>
                )}
              </div>
            )}

            {editingTransaction && view === "transactions" && (
              <section ref={editSectionRef} className="mt-6 scroll-mt-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-6">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-lg font-semibold">Editar lançamento</h2>
                  <button type="button" onClick={() => setEditingTransaction(null)} className="text-sm text-slate-400 hover:text-white">Cancelar</button>
                </div>
                <form key={editingTransaction._id} onSubmit={updateTransaction} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <input name="description" required minLength={2} defaultValue={editingTransaction.description.replace(/ \(\d+\/\d+\)$/, "")} aria-label="Descrição" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm" />
                  <textarea name="details" maxLength={2000} defaultValue={editingTransaction.details ?? ""} placeholder="Detalhes adicionais (opcional)" aria-label="Detalhes adicionais" className="min-h-20 rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm sm:col-span-2 lg:col-span-4" />
                  <CurrencyInput name="amount" required defaultCents={editingTransaction.amount} placeholder="0,00" aria-label="Valor em reais" />
                  <select name="type" value={editType} onChange={(event) => setEditType(event.target.value as Transaction["type"])} aria-label="Tipo" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm">
                    <option value="expense">Despesa</option><option value="income">Receita</option><option value="investment">Investimento</option>
                  </select>
                  <select name="categoryId" defaultValue={editingTransaction.categoryId ?? ""} aria-label="Categoria" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm">
                    <option value="">Sem categoria</option>{categories.filter((category) => category.type === editType).map((category) => <option key={category._id} value={category._id}>{category.name}</option>)}
                  </select>
                  {editType === "expense" && <select name="creditCardId" defaultValue={editingTransaction.creditCardId ?? ""} aria-label="Cartão de crédito" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm">
                    <option value="">Sem cartão de crédito</option>{creditCards.map((card) => <option key={card._id} value={card._id}>{card.name}</option>)}
                  </select>}
                  <label className="grid gap-1 text-xs text-slate-400">{editingTransaction.creditCardId ? "Data da compra" : "Data de vencimento"}<input name="date" type="date" required defaultValue={dateInputValue(editingTransaction.dueDate ?? editingTransaction.transactionDate)} aria-label={editingTransaction.creditCardId ? "Data da compra" : "Data de vencimento"} className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm text-white" /></label>
                  {editingTransaction.creditCardId ? <p className="rounded-lg bg-sky-400/5 px-3 py-2.5 text-sm text-sky-200">A quitação desta compra é controlada pela fatura.</p> : <select name="status" defaultValue={editingTransaction.status} aria-label="Status" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm">
                    <option value="pending">Pendente</option><option value="paid">{editType === "income" ? "Recebido" : "Pago"}</option><option value="cancelled">Cancelado</option>
                  </select>}
                  <button disabled={saving} className="rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-emerald-950 disabled:opacity-60 lg:col-span-2">{saving ? "Salvando..." : "Salvar alterações"}</button>
                </form>
              </section>
            )}

            <section className="mt-7">
              <div className="mb-4 flex items-center justify-between gap-3">
                <h2 className="font-semibold">{view === "dashboard" ? "Movimentações do mês" : `Lançamentos de ${monthLabel}`}</h2>
                {view === "dashboard" && <a href="/transactions" className="text-sm text-emerald-400">Ver lançamentos</a>}
              </div>
              {loading ? <p className="rounded-2xl border border-white/10 bg-white/5 px-5 py-8 text-sm text-slate-400">Carregando...</p> : monthlyEntries.length === 0 ? (
                <p className="rounded-2xl border border-white/10 bg-white/5 px-5 py-8 text-sm text-slate-400">Nenhum lançamento neste mês.</p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
                  {(view === "dashboard" ? monthlyEntries.slice(0, 6) : monthlyEntries).map((entry) => {
                    if (entry.kind === "invoice") {
                      return <CardInvoiceEntry
                        key={entry.invoice.id}
                        invoice={entry.invoice}
                        view={view}
                        onSetPaid={(invoice) => void updateInvoiceStatus(invoice)}
                        onEditPurchase={(purchase) => { setEditingTransaction(purchase); setEditType(purchase.type); }}
                        onDeletePurchase={(purchase) => void deleteTransaction(purchase)}
                        deletingTransactionId={deletingTransactionId}
                      />;
                    }
                    const item = entry.transaction;
                    return (
                    <details key={item._id} className={`group min-w-0 rounded-2xl border border-white/10 bg-white/[0.04] transition-colors hover:border-white/20 hover:bg-white/[0.06] ${item.status === "cancelled" ? "opacity-65" : ""}`}>
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 sm:p-5 [&::-webkit-details-marker]:hidden">
                        <div className="flex min-w-0 items-center gap-3">
                          <span aria-hidden="true" className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold ${item.type === "income" ? "bg-emerald-400/10 text-emerald-300" : item.type === "investment" ? "bg-sky-400/10 text-sky-300" : "bg-rose-400/10 text-rose-300"}`}>
                            {item.type === "income" ? "+" : item.type === "investment" ? "↗" : "−"}
                          </span>
                          <span className="min-w-0">
                            <span className="block break-words font-semibold leading-snug">{item.description}</span>
                            {item.details?.trim() && <span className="mt-1 block truncate text-xs font-normal text-slate-400">{item.details}</span>}
                            <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${item.status === "paid" ? "bg-emerald-400/10 text-emerald-300" : item.status === "cancelled" ? "bg-slate-400/10 text-slate-400" : "bg-amber-400/10 text-amber-300"}`}>
                              {item.status === "paid" ? item.type === "income" ? "Recebida" : "Pago" : item.status === "cancelled" ? "Cancelado" : "Pendente"}
                            </span>
                          </span>
                        </div>
                        <span className="flex shrink-0 items-center gap-3">
                          <span className={`text-right text-sm font-bold tracking-tight sm:text-base ${item.type === "income" ? "text-emerald-300" : item.type === "investment" ? "text-sky-300" : "text-white"}`}>
                            {item.type === "income" ? "+" : "−"}{currency.format(item.amount / 100)}
                          </span>
                          <span aria-hidden="true" className="text-slate-500 transition-transform group-open:rotate-180">⌄</span>
                        </span>
                      </summary>
                      <div className="border-t border-white/10 px-4 pb-4 pt-3 sm:px-5 sm:pb-5">
                        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                          <div>
                            <dt className="text-xs text-slate-500">Tipo</dt>
                            <dd className="mt-1 text-slate-200">{item.type === "income" ? "Receita" : item.type === "investment" ? "Investimento" : "Despesa"}</dd>
                          </div>
                          <div>
                            <dt className="text-xs text-slate-500">Categoria</dt>
                            <dd className="mt-1 break-words text-slate-200">{categories.find((category) => category._id === item.categoryId)?.name ?? "Sem categoria"}</dd>
                          </div>
                          <div>
                            <dt className="text-xs text-slate-500">Data do lançamento</dt>
                            <dd className="mt-1 text-slate-200">{formatDate(item.transactionDate)}</dd>
                          </div>
                          {item.dueDate && (
                            <div>
                              <dt className="text-xs text-slate-500">Vencimento</dt>
                              <dd className="mt-1 text-slate-200">{formatDate(item.dueDate)}</dd>
                            </div>
                          )}
                          {item.paidAt && (
                            <div>
                              <dt className="text-xs text-slate-500">{item.type === "income" ? "Recebido em" : "Pago em"}</dt>
                              <dd className="mt-1 text-slate-200">{formatDate(item.paidAt)}</dd>
                            </div>
                          )}
                          {item.installmentNumber && (
                            <div>
                              <dt className="text-xs text-slate-500">Parcelamento</dt>
                              <dd className="mt-1 text-slate-200">Parcela {item.installmentNumber}</dd>
                            </div>
                          )}
                          {item.recurringNumber && (
                            <div>
                              <dt className="text-xs text-slate-500">Recorrência</dt>
                              <dd className="mt-1 text-slate-200">Lançamento {item.recurringNumber}</dd>
                            </div>
                          )}
                        </dl>
                        {item.details?.trim() && (
                          <div className="mt-4 border-t border-white/10 pt-3">
                            <p className="text-xs text-slate-500">Detalhes</p>
                            <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-300">{item.details}</p>
                          </div>
                        )}
                        {(view === "transactions" || item.status === "pending") && (
                          <div className="mt-4 flex flex-wrap gap-2">
                            {view === "transactions" && item.status !== "cancelled" && <button type="button" onClick={() => { setEditingTransaction(item); setEditType(item.type); }} className="rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-white/10 hover:text-white">Editar</button>}
                            {item.status === "pending" && <button type="button" onClick={() => void markAsPaid(item)} className="rounded-lg border border-emerald-400/20 bg-emerald-400/5 px-3 py-2 text-xs font-medium text-emerald-300 transition-colors hover:bg-emerald-400/10">{item.type === "income" ? "Marcar como recebido" : "Marcar como pago"}</button>}
                            {view === "transactions" && <button type="button" disabled={deletingTransactionId === item._id} onClick={() => void deleteTransaction(item)} className="rounded-lg border border-red-400/20 px-3 py-2 text-xs font-medium text-red-300 transition-colors hover:bg-red-400/10 disabled:opacity-50">{deletingTransactionId === item._id ? "Excluindo..." : "Excluir"}</button>}
                          </div>
                        )}
                      </div>
                    </details>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
