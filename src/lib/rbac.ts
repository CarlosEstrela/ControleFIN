import { auth } from "@/auth";
import { connectToDatabase } from "@/lib/mongodb";
import { WorkspaceMember } from "@/models/core";

export async function requireWorkspace(workspaceId: string, allowed: Array<"admin" | "editor" | "viewer"> = ["admin", "editor", "viewer"]) {
  const session = await auth();
  if (!session?.user?.id) return { error: "Não autenticado", status: 401 } as const;
  if (!/^[a-f\d]{24}$/i.test(workspaceId)) return { error: "Workspace inválido", status: 400 } as const;
  await connectToDatabase();
  const member = await WorkspaceMember.findOne({ workspaceId, userId: session.user.id, status: "active" });
  if (!member || !allowed.includes(member.role)) return { error: "Sem permissão para este workspace", status: 403 } as const;
  return { session, member } as const;
}
