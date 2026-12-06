"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

type Workspace = { _id: string; name: string };
type Category = { _id: string; name: string; type: "income" | "expense" | "investment" };
type Budget = { _id: string; categoryId: string; plannedAmount: number; spendingLimit?: number };
type Transaction = { categoryId?: string; amount: number; type: string; status: string; dueDate?: string; transactionDate: string; paidAt?: string };

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function BudgetManager() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });
  const initialMonth = useRef(month);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadData = useCallback(async (id: string, selectedMonth: string) => {
    const year = selectedMonth.slice(0, 4);
    const monthNumber = Number(selectedMonth.slice(5, 7));
    const [categoryResponse, budgetResponse, transactionResponse] = await Promise.all([
      fetch(`/api/categories?workspaceId=${encodeURIComponent(id)}`),
      fetch(`/api/budgets?workspaceId=${encodeURIComponent(id)}&year=${year}&month=${monthNumber}`),
      fetch(`/api/transactions?workspaceId=${encodeURIComponent(id)}`),
    ]);
    const [categoryData, budgetData, transactionData] = await Promise.all([categoryResponse.json(), budgetResponse.json(), transactionResponse.json()]);
    if (!categoryResponse.ok || !budgetResponse.ok || !transactionResponse.ok) {
      const errorValue = categoryData.error ?? budgetData.error ?? transactionData.error;
      throw new Error(typeof errorValue === "string" ? errorValue : "Erro ao carregar orçamento");
    }
    setCategories(categoryData as Category[]);
    setBudgets(budgetData as Budget[]);
    setTransactions(transactionData as Transaction[]);
  }, []);

  useEffect(() => {
    void fetch("/api/workspaces")
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Erro ao carregar workspaces");
        const items = data as Workspace[];
        setWorkspaces(items);
        const stored = window.localStorage.getItem("active-workspace");
        const id = items.some((item) => item._id === stored) ? stored! : items[0]?._id ?? "";
        setWorkspaceId(id);
        if (id) {
          window.localStorage.setItem("active-workspace", id);
          await loadData(id, initialMonth.current);
        }
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Erro ao carregar dados"))
      .finally(() => setLoading(false));
  }, [loadData]);

  const categoryActuals = useMemo(() => {
    const yearMonth = month;
    return transactions.reduce<Record<string, number>>((totals, transaction) => {
      const date = transaction.status === "paid" && transaction.paidAt
        ? transaction.paidAt
        : transaction.dueDate ?? transaction.transactionDate;
      if (transaction.type === "expense" && transaction.status !== "cancelled" && transaction.categoryId && date.slice(0, 7) === yearMonth) {
        totals[transaction.categoryId] = (totals[transaction.categoryId] ?? 0) + transaction.amount;
      }
      return totals;
    }, {});
  }, [month, transactions]);

  async function saveBudget(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/budgets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId,
          year: Number(month.slice(0, 4)),
          month: Number(month.slice(5, 7)),
          categoryId: String(values.get("categoryId") ?? ""),
          plannedAmount: Math.round(Number(values.get("plannedAmount")) * 100),
          spendingLimit: values.get("spendingLimit") ? Math.round(Number(values.get("spendingLimit")) * 100) : undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível salvar o orçamento");
      await loadData(workspaceId, month);
      form.reset();
      setMessage("Orçamento salvo.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao salvar orçamento");
    } finally {
      setSaving(false);
    }
  }

  function changeMonth(value: string) {
    if (!value) return;
    setMonth(value);
    if (!workspaceId) return;
    setLoading(true);
    void loadData(workspaceId, value)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Erro ao carregar orçamento"))
      .finally(() => setLoading(false));
  }

  function changeWorkspace(id: string) {
    setWorkspaceId(id);
    window.localStorage.setItem("active-workspace", id);
    setLoading(true);
    void loadData(id, month)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Erro ao carregar orçamento"))
      .finally(() => setLoading(false));
  }

  const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(new Date(`${month}-01T12:00:00`));

  return (
    <main className="min-h-screen w-full min-w-0 bg-slate-950 px-4 py-8 text-white sm:px-6 sm:py-10">
      <div className="mx-auto w-full min-w-0 max-w-4xl">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div><a href="/dashboard" className="text-sm text-emerald-400">← Dashboard</a><h1 className="mt-4 text-3xl font-bold">Orçamentos</h1></div>
          <div className="flex max-w-full flex-wrap gap-2">
            {workspaces.length > 1 && <select aria-label="Workspace" value={workspaceId} onChange={(event) => changeWorkspace(event.target.value)} className="max-w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2">{workspaces.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}</select>}
            <input aria-label="Mês do orçamento" type="month" required value={month} onChange={(event) => changeMonth(event.target.value)} className="min-w-0 max-w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2" />
          </div>
        </div>
        <p className="mt-2 capitalize text-slate-400">{monthLabel}</p>
        {error && <p role="alert" className="mt-5 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}
        {message && <p role="status" className="mt-5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">{message}</p>}
        {!loading && workspaces.length === 0 ? <section className="mt-8 rounded-2xl border border-white/10 bg-white/5 p-6">Crie um workspace para configurar orçamentos. <a href="/workspaces" className="text-emerald-400">Criar workspace →</a></section> : (
          <>
            <form onSubmit={saveBudget} className="mt-7 grid min-w-0 gap-3 rounded-2xl border border-white/10 bg-white/5 p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-4">
              <select name="categoryId" required aria-label="Categoria do orçamento" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5">
                <option value="">Selecione categoria</option>{categories.filter((category) => category.type === "expense").map((category) => <option key={category._id} value={category._id}>{category.name}</option>)}
              </select>
              <input name="plannedAmount" required type="number" min="0" step="0.01" placeholder="Planejado (R$)" aria-label="Valor planejado" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5" />
              <input name="spendingLimit" type="number" min="0" step="0.01" placeholder="Limite (R$), opcional" aria-label="Limite de gastos" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5" />
              <button disabled={saving || !workspaceId} className="rounded-lg bg-emerald-500 px-4 py-2.5 font-semibold text-emerald-950 disabled:opacity-60">{saving ? "Salvando..." : "Salvar orçamento"}</button>
            </form>
            <section className="mt-6 overflow-hidden rounded-2xl border border-white/10 bg-white/5">
              <h2 className="border-b border-white/10 px-5 py-4 font-semibold">Planejado versus realizado</h2>
              {loading ? <p className="px-5 py-8 text-sm text-slate-400">Carregando...</p> : budgets.length === 0 ? <p className="px-5 py-8 text-sm text-slate-400">Nenhum orçamento cadastrado para este mês.</p> : (
                <div className="divide-y divide-white/10">
                  {budgets.map((budget) => {
                    const category = categories.find((item) => item._id === budget.categoryId);
                    const actual = categoryActuals[budget.categoryId] ?? 0;
                    const denominator = budget.spendingLimit || budget.plannedAmount;
                    const progress = denominator > 0 ? Math.min((actual / denominator) * 100, 100) : 0;
                    return <article key={budget._id} className="px-5 py-4">
                      <div className="flex flex-wrap justify-between gap-2"><p className="font-medium">{category?.name ?? "Categoria removida"}</p><p className="text-sm text-slate-300">{money.format(actual / 100)} / {money.format(budget.plannedAmount / 100)}</p></div>
                      <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-800"><div className={`h-full rounded-full ${budget.spendingLimit && actual > budget.spendingLimit ? "bg-red-400" : "bg-emerald-400"}`} style={{ width: `${progress}%` }} /></div>
                      {budget.spendingLimit != null && <p className="mt-2 text-xs text-slate-400">Limite: {money.format(budget.spendingLimit / 100)}</p>}
                    </article>;
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
