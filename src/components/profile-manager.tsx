"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { signOut } from "next-auth/react";

type Props = { name: string; email: string };
type SavingAction = "profile" | "password" | "";
type DeletedTransaction = {
  _id: string;
  workspaceId: string;
  workspaceName: string;
  description: string;
  amount: number;
  type: "income" | "expense" | "investment";
  transactionDate: string;
  deletedAt: string;
};

async function fetchDeletedTransactions(): Promise<DeletedTransaction[]> {
  const response = await fetch("/api/transactions/trash");
  const data: unknown = await response.json();
  if (!response.ok) {
    const apiError = data && typeof data === "object" && "error" in data && typeof data.error === "string"
      ? data.error
      : "Não foi possível carregar a lixeira";
    throw new Error(apiError);
  }
  if (!Array.isArray(data)) throw new Error("Resposta inválida ao carregar a lixeira");
  return data as DeletedTransaction[];
}

export function ProfileManager({ name: initialName, email }: Props) {
  const [name, setName] = useState(initialName);
  const [savedName, setSavedName] = useState(initialName);
  const [saving, setSaving] = useState<SavingAction>("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [deletedTransactions, setDeletedTransactions] = useState<DeletedTransaction[]>([]);
  const [loadingTrash, setLoadingTrash] = useState(true);
  const [restoringId, setRestoringId] = useState("");

  const loadTrash = useCallback(async () => {
    try {
      setDeletedTransactions(await fetchDeletedTransactions());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar a lixeira");
    } finally {
      setLoadingTrash(false);
    }
  }, []);

  useEffect(() => {
    void fetchDeletedTransactions()
      .then(setDeletedTransactions)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Não foi possível carregar a lixeira"))
      .finally(() => setLoadingTrash(false));
  }, []);

  async function restoreTransaction(item: DeletedTransaction) {
    setRestoringId(item._id);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/transactions/${encodeURIComponent(item._id)}/restore`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId: item.workspaceId }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const apiError = data && typeof data === "object" && "error" in data && typeof data.error === "string"
          ? data.error
          : "Não foi possível restaurar o lançamento";
        throw new Error(apiError);
      }
      setDeletedTransactions((current) => current.filter((transaction) => transaction._id !== item._id));
      setMessage("Lançamento restaurado.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível restaurar o lançamento");
    } finally {
      setRestoringId("");
    }
  }

  async function submitProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving("profile");
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível atualizar o perfil");
      setName(String(data.name));
      setSavedName(String(data.name));
      setMessage("Nome atualizado.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao atualizar o perfil");
    } finally {
      setSaving("");
    }
  }

  async function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const currentPassword = String(values.get("currentPassword") ?? "");
    const newPassword = String(values.get("newPassword") ?? "");
    if (newPassword !== String(values.get("confirmPassword") ?? "")) {
      setError("A confirmação da nova senha não corresponde.");
      return;
    }

    setSaving("password");
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Não foi possível alterar a senha");
      form.reset();
      setMessage("Senha alterada com sucesso.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro ao alterar a senha");
    } finally {
      setSaving("");
    }
  }

  return (
    <main className="min-h-screen w-full min-w-0 bg-slate-950 px-4 py-8 text-white sm:px-6 sm:py-10">
      <div className="mx-auto w-full min-w-0 max-w-3xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <a href="/dashboard" className="text-sm text-emerald-400 hover:text-emerald-300">← Dashboard</a>
          <button type="button" onClick={() => void signOut({ redirectTo: "/login" })} className="text-sm text-slate-400 hover:text-white">Sair da conta</button>
        </div>
        <h1 className="mt-5 text-3xl font-bold">Minha conta</h1>
        <p className="mt-2 text-slate-400">Gerencie seu perfil e suas credenciais de acesso.</p>

        {error && <p role="alert" className="mt-5 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}
        {message && <p role="status" className="mt-5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">{message}</p>}

        <section className="mt-7 rounded-2xl border border-white/10 bg-white/5 p-5 sm:p-6">
          <h2 className="text-lg font-semibold">Dados do perfil</h2>
          <form onSubmit={submitProfile} className="mt-4 grid gap-4">
            <label className="grid gap-2 text-sm text-slate-300">
              Nome
              <input name="name" required minLength={2} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} className="w-full rounded-lg border border-white/10 bg-slate-900 px-4 py-3 text-white" />
            </label>
            <label className="grid gap-2 text-sm text-slate-300">
              E-mail
              <input type="email" value={email} readOnly className="w-full rounded-lg border border-white/10 bg-slate-900/60 px-4 py-3 text-slate-400" />
              <span className="text-xs text-slate-500">O e-mail da conta não pode ser alterado por aqui, pois também identifica os convites para workspaces.</span>
            </label>
            <button disabled={saving !== "" || name.trim() === savedName} className="w-fit rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-emerald-950 disabled:cursor-not-allowed disabled:opacity-50">
              {saving === "profile" ? "Salvando..." : "Salvar perfil"}
            </button>
          </form>
        </section>

        <section className="mt-5 rounded-2xl border border-white/10 bg-white/5 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Lixeira de lançamentos</h2>
              <p className="mt-1 text-sm text-slate-400">Restaure lançamentos excluídos dos workspaces em que você é administrador.</p>
            </div>
            <button type="button" onClick={() => { setLoadingTrash(true); void loadTrash(); }} disabled={loadingTrash} className="rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/10 disabled:opacity-50">
              Atualizar
            </button>
          </div>
          {loadingTrash ? (
            <p className="mt-4 text-sm text-slate-400">Carregando lixeira...</p>
          ) : deletedTransactions.length === 0 ? (
            <p className="mt-4 text-sm text-slate-400">A lixeira está vazia.</p>
          ) : (
            <ul className="mt-4 grid gap-3">
              {deletedTransactions.map((item) => (
                <li key={item._id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/50 p-4">
                  <div className="min-w-0">
                    <p className="break-words font-medium">{item.description}</p>
                    <p className="mt-1 text-xs text-slate-400">
                      {item.workspaceName} · {new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(item.amount / 100)} · excluído em {new Intl.DateTimeFormat("pt-BR").format(new Date(item.deletedAt))}
                    </p>
                  </div>
                  <button type="button" onClick={() => void restoreTransaction(item)} disabled={restoringId === item._id} className="rounded-lg border border-emerald-400/20 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-400/10 disabled:opacity-50">
                    {restoringId === item._id ? "Restaurando..." : "Restaurar"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="mt-5 rounded-2xl border border-white/10 bg-white/5 p-5 sm:p-6">
          <h2 className="text-lg font-semibold">Alterar senha</h2>
          <p className="mt-1 text-sm text-slate-400">Use uma senha com pelo menos seis caracteres.</p>
          <form onSubmit={submitPassword} className="mt-4 grid gap-4">
            <label className="grid gap-2 text-sm text-slate-300">
              Senha atual
              <input name="currentPassword" type="password" required minLength={6} autoComplete="current-password" className="w-full rounded-lg border border-white/10 bg-slate-900 px-4 py-3 text-white" />
            </label>
            <label className="grid gap-2 text-sm text-slate-300">
              Nova senha
              <input name="newPassword" type="password" required minLength={6} autoComplete="new-password" className="w-full rounded-lg border border-white/10 bg-slate-900 px-4 py-3 text-white" />
            </label>
            <label className="grid gap-2 text-sm text-slate-300">
              Confirmar nova senha
              <input name="confirmPassword" type="password" required minLength={6} autoComplete="new-password" className="w-full rounded-lg border border-white/10 bg-slate-900 px-4 py-3 text-white" />
            </label>
            <button disabled={saving !== ""} className="w-fit rounded-lg border border-white/10 px-4 py-2.5 text-sm font-semibold hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50">
              {saving === "password" ? "Alterando..." : "Alterar senha"}
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}
