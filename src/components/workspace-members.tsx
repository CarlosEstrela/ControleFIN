"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";

type Member = { userId: string; name: string; email: string; role: "admin" | "editor" | "viewer"; isOwner: boolean };

export function WorkspaceMembers({ workspaceId }: { workspaceId: string }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [myRole, setMyRole] = useState<Member["role"]>("viewer");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadMembers = useCallback(async () => {
    const response = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/members`);
    const data = await response.json();
    if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Erro ao carregar membros");
    setMembers(data.members as Member[]);
    setMyRole(data.myRole as Member["role"]);
  }, [workspaceId]);

  useEffect(() => {
    void fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/members`)
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Erro ao carregar membros");
        setMembers(data.members as Member[]);
        setMyRole(data.myRole as Member["role"]);
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Erro ao carregar membros"))
      .finally(() => setLoading(false));
  }, [workspaceId]);

  async function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: values.get("email") }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível adicionar o usuário");
      setMessage(`${String(data.name)} foi adicionado ao workspace como editor.`);
      setEmail("");
      form.reset();
      await loadMembers();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao adicionar o usuário");
    } finally {
      setSaving(false);
    }
  }

  async function updateRole(userId: string, role: Member["role"]) {
    setError("");
    try {
      const response = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/members`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, role }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível alterar a permissão");
      await loadMembers();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao alterar a permissão");
    }
  }

  async function removeMember(userId: string) {
    if (!window.confirm("Remover este membro do workspace? Os lançamentos existentes serão preservados.")) return;
    setError("");
    try {
      const response = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/members?userId=${encodeURIComponent(userId)}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível remover o membro");
      await loadMembers();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao remover membro");
    }
  }

  return (
    <main className="min-h-screen w-full min-w-0 bg-slate-950 px-4 py-8 text-white sm:px-6 sm:py-10">
      <div className="mx-auto w-full min-w-0 max-w-4xl">
        <a href="/workspaces" className="text-sm text-emerald-400">← Workspaces</a>
        <h1 className="mt-4 text-3xl font-bold">Membros do workspace</h1>
        <p className="mt-2 text-sm text-slate-400">Seu perfil: {myRole === "admin" ? "Administrador" : myRole === "editor" ? "Editor" : "Visualizador"}</p>
        {error && <p role="alert" className="mt-5 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}
        {message && <p role="status" className="mt-5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">{message}</p>}

        {myRole === "admin" && (
          <section className="mt-7 rounded-2xl border border-white/10 bg-white/5 p-6">
            <h2 className="font-semibold">Adicionar alguém ao workspace</h2>
            <p className="mt-1 text-sm text-slate-400">Informe o e-mail de uma conta existente para adicioná-la imediatamente como editor, sem convite ou confirmação.</p>
            <form onSubmit={addMember} className="mt-4 grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
              <input name="email" required type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="E-mail do participante" aria-label="E-mail do participante" className="min-w-0 rounded-lg border border-white/10 bg-slate-900 px-4 py-3" />
              <button disabled={saving} className="rounded-lg bg-emerald-500 px-4 py-3 font-semibold text-emerald-950 disabled:opacity-60">{saving ? "Adicionando..." : "Adicionar usuário"}</button>
            </form>
          </section>
        )}

        <section className="mt-6 overflow-hidden rounded-2xl border border-white/10 bg-white/5">
          <h2 className="border-b border-white/10 px-5 py-4 font-semibold">Participantes</h2>
          {loading ? <p className="px-5 py-7 text-sm text-slate-400">Carregando...</p> : members.length === 0 ? <p className="px-5 py-7 text-sm text-slate-400">Nenhum participante encontrado.</p> : (
            <ul className="divide-y divide-white/10">
              {members.map((member) => <li key={member.userId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div className="min-w-0"><p className="break-words font-medium">{member.name}{member.isOwner ? " · Proprietário" : ""}</p><p className="mt-1 break-all text-sm text-slate-400">{member.email}</p></div>
                <div className="flex flex-wrap items-center gap-2">
                  {myRole === "admin" && !member.isOwner ? <select aria-label={`Perfil de ${member.name}`} value={member.role} onChange={(event) => void updateRole(member.userId, event.target.value as Member["role"])} className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-sm"><option value="admin">Admin</option><option value="editor">Editor</option><option value="viewer">Visualizador</option></select> : <span className="rounded-full bg-white/10 px-3 py-1 text-xs">{member.role}</span>}
                  {myRole === "admin" && !member.isOwner && <button type="button" onClick={() => void removeMember(member.userId)} className="rounded-lg border border-red-400/20 px-3 py-2 text-sm text-red-300 hover:bg-red-400/10">Remover</button>}
                </div>
              </li>)}
            </ul>
          )}
        </section>

      </div>
    </main>
  );
}
