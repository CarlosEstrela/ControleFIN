"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { CurrencyInput, parseBRLToCents } from "@/components/currency-input";

type Workspace = { _id: string; name: string };
type CreditCard = {
  _id: string;
  name: string;
  limit: number;
  closingDay: number;
  dueDay: number;
  active: boolean;
};

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

async function readJson(response: Response) {
  return response.json().catch(() => ({})) as Promise<Record<string, unknown>>;
}

export function CardManager() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [cards, setCards] = useState<CreditCard[]>([]);
  const [editing, setEditing] = useState<CreditCard | null>(null);
  const [createFormOpen, setCreateFormOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadCards = useCallback(async (id: string) => {
    const response = await fetch(`/api/cards?workspaceId=${encodeURIComponent(id)}&includeInactive=true`);
    const data = await readJson(response);
    if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Erro ao carregar cartões");
    setCards(data as unknown as CreditCard[]);
  }, []);

  useEffect(() => {
    void fetch("/api/workspaces")
      .then(async (response) => {
        const data = await readJson(response);
        if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Erro ao carregar workspaces");
        const items = data as unknown as Workspace[];
        setWorkspaces(items);
        const stored = window.localStorage.getItem("active-workspace");
        const selected = items.some((workspace) => workspace._id === stored) ? stored! : items[0]?._id ?? "";
        setWorkspaceId(selected);
        if (selected) {
          window.localStorage.setItem("active-workspace", selected);
          await loadCards(selected);
        }
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Erro ao carregar cartões"))
      .finally(() => setLoading(false));
  }, [loadCards]);

  async function changeWorkspace(id: string) {
    setWorkspaceId(id);
    window.localStorage.setItem("active-workspace", id);
    setLoading(true);
    setError("");
    try {
      await loadCards(id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao carregar cartões");
    } finally {
      setLoading(false);
    }
  }

  async function createCard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/cards?workspaceId=${encodeURIComponent(workspaceId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: values.get("name"),
          limit: parseBRLToCents(values.get("limit")),
          closingDay: Number(values.get("closingDay")),
          dueDay: Number(values.get("dueDay")),
        }),
      });
      const data = await readJson(response);
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível cadastrar o cartão");
      form.reset();
      await loadCards(workspaceId);
      setCreateFormOpen(false);
      setMessage("Cartão cadastrado.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao cadastrar cartão");
    } finally {
      setSaving(false);
    }
  }

  async function updateCard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const values = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/cards/${encodeURIComponent(editing._id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId,
          name: values.get("name"),
          limit: parseBRLToCents(values.get("limit")),
          closingDay: Number(values.get("closingDay")),
          dueDay: Number(values.get("dueDay")),
        }),
      });
      const data = await readJson(response);
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível atualizar o cartão");
      setEditing(null);
      await loadCards(workspaceId);
      setMessage("Cartão atualizado.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao atualizar o cartão");
    } finally {
      setSaving(false);
    }
  }

  async function archiveCard(card: CreditCard) {
    if (!window.confirm(`Remover o cartão “${card.name}”? Ele sairá das opções de novos lançamentos, mas as faturas e compras anteriores serão preservadas.`)) return;
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/cards/${encodeURIComponent(card._id)}?workspaceId=${encodeURIComponent(workspaceId)}`, { method: "DELETE" });
      const data = await readJson(response);
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível remover o cartão");
      await loadCards(workspaceId);
      setMessage("Cartão removido. O histórico foi preservado.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao remover o cartão");
    }
  }

  async function restoreCard(card: CreditCard) {
    setError("");
    try {
      const response = await fetch(`/api/cards/${encodeURIComponent(card._id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId, active: true }),
      });
      const data = await readJson(response);
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível restaurar o cartão");
      await loadCards(workspaceId);
      setMessage("Cartão restaurado.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao restaurar o cartão");
    }
  }

  return (
    <>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-400">Gerencie cartões e preserve o histórico das faturas.</p>
        <div className="flex items-center gap-3">
          {workspaces.length > 1 && <select aria-label="Workspace dos cartões" value={workspaceId} onChange={(event) => void changeWorkspace(event.target.value)} className="max-w-[min(60vw,16rem)] rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-sm text-white">
            {workspaces.map((workspace) => <option key={workspace._id} value={workspace._id}>{workspace.name}</option>)}
          </select>}
          {workspaceId && <button
            type="button"
            aria-label={createFormOpen ? "Fechar formulário de cartão" : "Adicionar cartão"}
            aria-expanded={createFormOpen}
            aria-controls="add-credit-card-form"
            onClick={() => setCreateFormOpen((open) => !open)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-3xl font-light leading-none text-emerald-950 shadow-lg shadow-emerald-950/20 transition hover:bg-emerald-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300"
          >
            <span aria-hidden="true">{createFormOpen ? "−" : "+"}</span>
          </button>}
        </div>
      </div>
      {error && <p role="alert" className="mt-5 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}
      {message && <p role="status" className="mt-5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">{message}</p>}

      {!workspaceId && !loading ? <section className="mt-7 rounded-2xl border border-white/10 bg-white/5 p-6">
        <p className="font-medium">Crie ou selecione um workspace antes de cadastrar cartões.</p>
        <a href="/workspaces" className="mt-3 inline-block text-sm text-emerald-400 hover:text-emerald-300">Ir para Workspaces</a>
      </section> : <>
        <div>
          {createFormOpen && <form id="add-credit-card-form" onSubmit={createCard} className="mt-4 rounded-2xl border border-white/10 bg-white/5 p-5 sm:p-6">
            <h2 className="font-semibold">Adicionar cartão</h2>
            <p className="mt-1 text-sm text-slate-400">Informe o limite e os dias de fechamento e vencimento da fatura.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <input name="name" required minLength={2} maxLength={100} placeholder="Nome do cartão" aria-label="Nome do cartão" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm" />
              <CurrencyInput name="limit" required placeholder="0,00" aria-label="Limite do cartão em reais" />
              <label className="grid gap-1 text-xs text-slate-400">Dia de fechamento<input name="closingDay" required type="number" min="1" max="31" aria-label="Dia de fechamento" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm text-white" /></label>
              <label className="grid gap-1 text-xs text-slate-400">Dia de vencimento<input name="dueDay" required type="number" min="1" max="31" aria-label="Dia de vencimento" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm text-white" /></label>
              <button disabled={saving || !workspaceId} className="rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-emerald-950 disabled:opacity-60 sm:col-span-2 lg:col-span-4">{saving ? "Salvando..." : "Cadastrar cartão"}</button>
            </div>
          </form>}
        </div>

        <section className="mt-7">
          <h2 className="font-semibold">Cartões cadastrados</h2>
          {loading ? <p className="mt-4 text-sm text-slate-400">Carregando cartões...</p> : cards.length === 0 ? <p className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-7 text-sm text-slate-400">Nenhum cartão cadastrado neste workspace.</p> : (
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {cards.map((card) => <li key={card._id} className={`rounded-2xl border p-5 ${card.active ? "border-white/10 bg-white/[0.04]" : "border-white/5 bg-white/[0.02] opacity-70"}`}>
                {editing?._id === card._id ? <form onSubmit={updateCard} className="grid gap-3">
                  <input name="name" required minLength={2} maxLength={100} defaultValue={card.name} aria-label="Nome do cartão" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm" />
                  <CurrencyInput name="limit" required defaultCents={card.limit} placeholder="0,00" aria-label="Limite do cartão em reais" />
                  <label className="grid gap-1 text-xs text-slate-400">Dia de fechamento<input name="closingDay" required type="number" min="1" max="31" defaultValue={card.closingDay} aria-label="Dia de fechamento" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm text-white" /></label>
                  <label className="grid gap-1 text-xs text-slate-400">Dia de vencimento<input name="dueDay" required type="number" min="1" max="31" defaultValue={card.dueDay} aria-label="Dia de vencimento" className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm text-white" /></label>
                  <div className="flex flex-wrap gap-2">
                    <button disabled={saving} className="rounded-lg bg-emerald-500 px-3 py-2 text-sm font-semibold text-emerald-950 disabled:opacity-60">{saving ? "Salvando..." : "Salvar"}</button>
                    <button type="button" onClick={() => setEditing(null)} className="rounded-lg border border-white/10 px-3 py-2 text-sm text-slate-300">Cancelar</button>
                  </div>
                </form> : <>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-words text-lg font-semibold">{card.name}</p>
                      <p className="mt-2 text-xl font-bold text-white">{currency.format(card.limit / 100)}</p>
                      <p className="mt-2 text-xs text-slate-400">Limite · fecha dia {card.closingDay} · vence dia {card.dueDay}</p>
                    </div>
                    <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase ${card.active ? "bg-emerald-400/10 text-emerald-300" : "bg-slate-400/10 text-slate-400"}`}>{card.active ? "Ativo" : "Removido"}</span>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-white/10 pt-4">
                    {card.active ? <>
                      <button type="button" onClick={() => setEditing(card)} className="rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/10">Editar nome/limite</button>
                      <button type="button" onClick={() => void archiveCard(card)} className="rounded-lg border border-red-400/20 px-3 py-2 text-xs font-medium text-red-300 hover:bg-red-400/10">Remover</button>
                    </> : <button type="button" onClick={() => void restoreCard(card)} className="rounded-lg border border-emerald-400/20 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-400/10">Restaurar cartão</button>}
                  </div>
                </>}
              </li>)}
            </ul>
          )}
        </section>
      </>}
    </>
  );
}
