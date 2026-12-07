"use client";

import { useState } from "react";

export function InvitationAcceptance({ token }: { token: string }) {
  const [error, setError] = useState("");
  const [workspaceId, setWorkspaceId] = useState("");
  const [loading, setLoading] = useState(false);

  async function accept() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/invitations/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível aceitar o convite");
      const acceptedWorkspaceId = String(data.workspaceId);
      window.localStorage.setItem("active-workspace", acceptedWorkspaceId);
      setWorkspaceId(acceptedWorkspaceId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao aceitar o convite");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen w-full min-w-0 items-center justify-center bg-slate-950 px-4 py-8 text-white sm:px-6">
      <section className="w-full min-w-0 max-w-md rounded-2xl border border-white/10 bg-white/5 p-5 sm:p-7">
        <h1 className="text-2xl font-bold">Convite para workspace</h1>
        <p className="mt-2 text-sm text-slate-400">Entre com o e-mail que recebeu o convite para entrar no espaço financeiro.</p>
        {error && <p role="alert" className="mt-5 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}
        {workspaceId ? <a href="/dashboard" className="mt-6 inline-block rounded-lg bg-emerald-500 px-4 py-3 font-semibold text-emerald-950">Convite aceito · Ir ao dashboard</a> : (
          <div className="mt-6 flex flex-wrap gap-3">
            <button type="button" disabled={loading} onClick={() => void accept()} className="rounded-lg bg-emerald-500 px-4 py-3 font-semibold text-emerald-950 disabled:opacity-60">{loading ? "Validando..." : "Aceitar convite"}</button>
            <a href="/login" className="rounded-lg border border-white/15 px-4 py-3 font-semibold">Entrar</a>
          </div>
        )}
      </section>
    </main>
  );
}
