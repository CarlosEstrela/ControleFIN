"use client";

import { getSession, signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { getSafeCallbackUrl } from "@/lib/safe-callback-url";

export default function LoginPage() {
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);
    const form = new FormData(event.currentTarget);
    try {
      const callbackUrl = getSafeCallbackUrl(window.location.search);
      const result = await signIn("credentials", { email: String(form.get("email") ?? ""), password: String(form.get("password") ?? ""), redirect: false, callbackUrl });
      if (result?.error) setError("E-mail ou senha inválidos");
      else if (!(await getSession())) setError("Login aceito, mas a sessão não foi salva neste navegador. Confira cookies e tente novamente.");
      else window.location.assign(callbackUrl);
    } catch {
      setError("Falha de conexão. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }
  return <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-white"><form onSubmit={submit} className="w-full max-w-sm rounded-2xl border border-white/10 bg-white/5 p-7"><h1 className="text-2xl font-bold">Entrar</h1><div className="mt-6 grid gap-4"><input name="email" type="email" required placeholder="E-mail" className="rounded-lg border border-white/10 bg-slate-900 px-4 py-3"/><input name="password" type="password" required minLength={6} placeholder="Senha" className="rounded-lg border border-white/10 bg-slate-900 px-4 py-3"/><button disabled={loading} className="rounded-lg bg-emerald-500 px-4 py-3 font-semibold text-emerald-950 disabled:cursor-not-allowed disabled:opacity-60">{loading ? "Entrando..." : "Entrar"}</button>{error && <p className="text-sm text-red-400">{error}</p>}<a href="/register" onClick={(event) => { event.preventDefault(); const callback = getSafeCallbackUrl(window.location.search); router.push(`/register?callbackUrl=${encodeURIComponent(callback)}`); }} className="text-center text-sm text-slate-400">Criar uma conta</a></div></form></main>;
}
