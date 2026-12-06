import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { WorkspaceManager } from "@/components/workspace-manager";

export const dynamic = "force-dynamic";

export default async function WorkspacesPage() {
  const session = await auth();
  if (!session) redirect("/login");
  return (
    <main className="min-h-screen w-full min-w-0 bg-slate-950 px-4 py-8 text-white sm:px-6 sm:py-10">
      <div className="mx-auto w-full min-w-0 max-w-3xl">
        <a href="/dashboard" className="text-sm text-emerald-400">← Voltar ao dashboard</a>
        <h1 className="mt-4 text-3xl font-bold">Workspaces</h1>
        <p className="mt-2 text-slate-400">Espaços financeiros compartilhados com permissões por membro.</p>
        <WorkspaceManager />
      </div>
    </main>
  );
}
