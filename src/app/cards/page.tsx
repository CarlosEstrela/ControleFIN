import { auth } from "@/auth";
import { CardManager } from "@/components/card-manager";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function CardsPage() {
  const session = await auth();
  if (!session) redirect("/login");
  return (
    <main className="min-h-screen w-full min-w-0 bg-slate-950 px-4 py-8 text-white sm:px-6 sm:py-10">
      <div className="mx-auto w-full min-w-0 max-w-5xl">
        <a href="/dashboard" className="text-sm text-emerald-400">← Voltar ao dashboard</a>
        <h1 className="mt-4 text-3xl font-bold">Cartões de crédito</h1>
        <CardManager />
      </div>
    </main>
  );
}
