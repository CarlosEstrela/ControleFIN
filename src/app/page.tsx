export default function Home() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-white">
      <div className="max-w-3xl text-center">
        <div className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500 text-2xl font-bold text-emerald-950">$</div>
        <p className="text-sm font-semibold uppercase tracking-[0.25em] text-emerald-400">Controle financeiro compartilhado</p>
        <h1 className="mt-5 text-5xl font-bold leading-tight">Todas as finanças da casa em um só lugar.</h1>
        <p className="mx-auto mt-5 max-w-xl text-lg text-slate-400">Organize receitas, despesas, investimentos e parcelamentos com sua família ou equipe.</p>
        <div className="mt-8 flex justify-center gap-3"><a href="/register" className="rounded-lg bg-emerald-500 px-5 py-3 font-semibold text-emerald-950">Criar conta</a><a href="/login" className="rounded-lg border border-white/15 px-5 py-3 font-semibold">Entrar</a></div>
      </div>
    </main>
  );
}
