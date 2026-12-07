import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { connectToDatabase } from "@/lib/mongodb";
import { Transaction } from "@/models/finance";
import { Workspace, WorkspaceMember } from "@/models/core";

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  try {
    await connectToDatabase();
    const memberships = await WorkspaceMember.find({
      userId: session.user.id,
      status: "active",
      role: "admin",
    }).lean();
    const workspaceIds = memberships.map((member) => member.workspaceId);
    if (workspaceIds.length === 0) return NextResponse.json([]);

    const [transactions, workspaces] = await Promise.all([
      Transaction.find({ workspaceId: { $in: workspaceIds }, deletedAt: { $exists: true } })
        .sort({ deletedAt: -1 })
        .lean(),
      Workspace.find({ _id: { $in: workspaceIds } }).select("name").lean(),
    ]);
    const workspaceNames = new Map(workspaces.map((workspace) => [String(workspace._id), workspace.name]));
    return NextResponse.json(transactions.map((transaction) => ({
      ...transaction,
      workspaceName: workspaceNames.get(String(transaction.workspaceId)) ?? "Workspace",
    })));
  } catch (error) {
    console.error("Falha ao carregar lançamentos excluídos:", error);
    return NextResponse.json({ error: "Não foi possível carregar a lixeira" }, { status: 500 });
  }
}
