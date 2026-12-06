"use client";

import { getSession, signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { getSafeCallbackUrl } from "@/lib/safe-callback-url";

export default function RegisterPage() {
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);
    const form = new FormData(event.currentTarget);
    const payload = {
      name: String(form.get("name") ?? ""),
      email: String(form.get("email") ?? ""),
      password: String(form.get("password") ?? ""),
    };

    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setError(typeof data?.error === "string" ? data.error : "Não foi possível criar a conta");
        return;
      }

      const callbackUrl = getSafeCallbackUrl(window.location.search);
      const result = await signIn("credentials", {
        email: payload.email,
        password: payload.password,
        redirect: false,
        callbackUrl,
      });
      if (result?.error) setError("Conta criada, mas não foi possível entrar. Tente fazer login.");
      else if (!(await getSession())) setError("Conta criada, mas a sessão não foi salva neste navegador. Faça login novamente.");
      else window.location.assign(callbackUrl);
    } catch {
      setError("Falha de conexão. Verifique sua internet e tente novamente.");
    } finally {
      setLoading(false);
    }
  }
  return <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-white"><form onSubmit={submit} className="w-full max-w-sm rounded-2xl border border-white/10 bg-white/5 p-7"><h1 className="text-2xl font-bold">Criar conta</h1><div className="mt-6 grid gap-4"><input name="name" required minLength={2} placeholder="Nome" className="rounded-lg border border-white/10 bg-slate-900 px-4 py-3"/><input name="email" type="email" required placeholder="E-mail" className="rounded-lg border border-white/10 bg-slate-900 px-4 py-3"/><input name="password" type="password" required minLength={6} placeholder="Senha" className="rounded-lg border border-white/10 bg-slate-900 px-4 py-3"/><button disabled={loading} className="rounded-lg bg-emerald-500 px-4 py-3 font-semibold text-emerald-950 disabled:cursor-not-allowed disabled:opacity-60">{loading ? "Criando conta..." : "Cadastrar"}</button>{error && <p className="text-sm text-red-400">{String(error)}</p>}<a href="/login" onClick={(event) => { event.preventDefault(); const callback = getSafeCallbackUrl(window.location.search); router.push(`/login?callbackUrl=${encodeURIComponent(callback)}`); }} className="text-center text-sm text-slate-400">Já tenho uma conta</a></div></form></main>;
}
