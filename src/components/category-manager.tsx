"use client";

import { FormEvent, useEffect, useState } from "react";

type Workspace = { _id: string; name: string };
type Category = { _id: string; name: string; type: "income" | "expense" | "investment" };

const typeLabels: Record<Category["type"], string> = {
  income: "Receita",
  expense: "Despesa",
  investment: "Investimento",
};

export function CategoryManager() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void fetch("/api/workspaces")
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Erro ao carregar workspaces");
        const items = data as Workspace[];
        setWorkspaces(items);
        const stored = window.localStorage.getItem("active-workspace");
        const activeId = items.some((item) => item._id === stored) ? stored! : items[0]?._id ?? "";
        setWorkspaceId(activeId);
        if (activeId) {
          window.localStorage.setItem("active-workspace", activeId);
          const categoryResponse = await fetch(`/api/categories?workspaceId=${encodeURIComponent(activeId)}`);
          const categoryData = await categoryResponse.json();
          if (!categoryResponse.ok) throw new Error(typeof categoryData.error === "string" ? categoryData.error : "Erro ao carregar categorias");
          setCategories(categoryData as Category[]);
        }
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Erro ao carregar categorias"))
      .finally(() => setLoading(false));
  }, []);

  async function addCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setError("");
    setSaving(true);
    try {
      const response = await fetch("/api/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId,
          name: String(values.get("name") ?? ""),
          type: values.get("type"),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível criar a categoria");
      setCategories((current) => [...current, data as Category].sort((a, b) => a.name.localeCompare(b.name)));
      form.reset();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao criar categoria");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="min-h-screen w-full min-w-0 bg-slate-950 px-4 py-8 text-white sm:px-6 sm:py-10">
      <div className="mx-auto w-full min-w-0 max-w-3xl">
        <a href="/dashboard" className="text-sm text-emerald-400">← Voltar ao dashboard</a>
        <h1 className="mt-4 text-3xl font-bold">Categorias</h1>
        {workspaces.length > 1 && (
          <label className="mt-5 grid gap-2 text-sm text-slate-300">
            Workspace
            <select value={workspaceId} onChange={(event) => {
              const nextId = event.target.value;
              setWorkspaceId(nextId);
              window.localStorage.setItem("active-workspace", nextId);
              setLoading(true);
              void fetch(`/api/categories?workspaceId=${encodeURIComponent(nextId)}`)
                .then(async (response) => {
                  const data = await response.json();
                  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Erro ao carregar categorias");
                  setCategories(data as Category[]);
                })
                .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Erro ao carregar categorias"))
                .finally(() => setLoading(false));
            }} className="rounded-lg border border-white/10 bg-slate-900 px-4 py-3">
              {workspaces.map((workspace) => <option key={workspace._id} value={workspace._id}>{workspace.name}</option>)}
            </select>
          </label>
        )}
        {error && <p role="alert" className="mt-5 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}
        {!loading && workspaces.length === 0 ? (
          <section className="mt-8 rounded-2xl border border-white/10 bg-white/5 p-6">
            <p className="text-slate-300">Crie um workspace antes de configurar categorias.</p>
            <a href="/workspaces" className="mt-4 inline-block text-emerald-400">Ir para workspaces →</a>
          </section>
        ) : (
          <>
            <form onSubmit={addCategory} className="mt-8 grid min-w-0 gap-3 rounded-2xl border border-white/10 bg-white/5 p-4 sm:grid-cols-[minmax(0,1fr)_180px_auto] sm:p-6">
              <input name="name" required minLength={2} maxLength={60} placeholder="Nome da categoria" aria-label="Nome da categoria" className="rounded-lg border border-white/10 bg-slate-900 px-4 py-3" />
              <select name="type" aria-label="Tipo da categoria" className="rounded-lg border border-white/10 bg-slate-900 px-4 py-3">
                <option value="expense">Despesa</option><option value="income">Receita</option><option value="investment">Investimento</option>
              </select>
              <button disabled={saving || !workspaceId} className="rounded-lg bg-emerald-500 px-4 py-3 font-semibold text-emerald-950 disabled:opacity-60">{saving ? "Salvando..." : "Adicionar"}</button>
            </form>
            <section className="mt-5 rounded-2xl border border-white/10 bg-white/5 p-6">
              <h2 className="font-semibold">Categorias cadastradas</h2>
              {loading ? <p className="mt-4 text-sm text-slate-400">Carregando...</p> : categories.length === 0 ? <p className="mt-4 text-sm text-slate-400">Nenhuma categoria cadastrada neste workspace.</p> : (
                <ul className="mt-4 divide-y divide-white/10">
                  {categories.map((category) => <li key={category._id} className="flex flex-wrap justify-between gap-2 py-3"><span className="min-w-0 break-words">{category.name}</span><span className="shrink-0 text-sm text-slate-400">{typeLabels[category.type]}</span></li>)}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
