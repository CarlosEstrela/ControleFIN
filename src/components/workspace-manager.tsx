"use client";

import { FormEvent, useEffect, useState } from "react";

type Workspace = { _id: string; name: string; description?: string };

export function WorkspaceManager() {
  const [error, setError] = useState("");
  const [created, setCreated] = useState("");
  const [loading, setLoading] = useState(false);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);

  useEffect(() => {
    void fetch("/api/workspaces")
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Erro ao carregar workspaces");
        setWorkspaces(data as Workspace[]);
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Erro ao carregar workspaces"));
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setCreated("");
    setLoading(true);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);

    try {
      const response = await fetch("/api/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: String(form.get("name") ?? ""),
          description: String(form.get("description") ?? ""),
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        if (typeof data?.error === "string") setError(data.error);
        else setError("Não foi possível criar o workspace. Verifique se você está conectado à sua conta.");
        return;
      }
      setCreated(data.name);
      setWorkspaces((current) => [...current, data as Workspace]);
      formElement.reset();
    } catch {
      setError("Falha de conexão. Verifique sua internet e tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <section className="mt-8 rounded-2xl border border-white/10 bg-white/5 p-6">
        <h2 className="font-semibold">Seus espaços</h2>
        {workspaces.length === 0 ? <p className="mt-3 text-sm text-slate-400">Você ainda não participa de um workspace.</p> : (
          <ul className="mt-3 divide-y divide-white/10">
            {workspaces.map((workspace) => <li key={workspace._id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p className="font-medium">{workspace.name}</p>{workspace.description && <p className="mt-1 text-sm text-slate-400">{workspace.description}</p>}</div><a href={`/workspaces/${workspace._id}/members`} className="text-sm text-emerald-400 hover:text-emerald-300">Gerenciar membros</a></li>)}
          </ul>
        )}
      </section>
      <form onSubmit={onSubmit} className="mt-5 grid gap-3 rounded-2xl border border-white/10 bg-white/5 p-6">
        <h2 className="font-semibold">Criar workspace</h2>
        <label className="text-sm" htmlFor="workspace-name">Nome do workspace</label>
        <input id="workspace-name" name="name" required minLength={2} className="rounded-lg border border-white/10 bg-slate-900 px-4 py-3 outline-none focus:border-emerald-500" placeholder="Casa" />
        <label className="text-sm" htmlFor="workspace-description">Descrição</label>
        <textarea id="workspace-description" name="description" className="min-h-24 rounded-lg border border-white/10 bg-slate-900 px-4 py-3 outline-none focus:border-emerald-500" placeholder="Finanças da família" />
        <button disabled={loading} className="mt-2 rounded-lg bg-emerald-500 px-4 py-3 font-semibold text-emerald-950 disabled:cursor-not-allowed disabled:opacity-60" type="submit">{loading ? "Criando..." : "Criar workspace"}</button>
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        {created && <p role="status" className="text-sm text-emerald-400">Workspace “{created}” criado.</p>}
      </form>
    </>
  );
}
