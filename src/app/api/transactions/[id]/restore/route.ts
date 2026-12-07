import { NextResponse } from "next/server";
import { z } from "zod";
import { connectToDatabase } from "@/lib/mongodb";
import { requireWorkspace } from "@/lib/rbac";
import { Transaction } from "@/models/finance";
import { AuditLog } from "@/models/sync";

const schema = z.object({ workspaceId: z.string().min(1) }).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Corpo da requisição inválido" }, { status: 400 });
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const access = await requireWorkspace(parsed.data.workspaceId, ["admin"]);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });

  try {
    await connectToDatabase();
    const previous = await Transaction.findOne({
      _id: id,
      workspaceId: parsed.data.workspaceId,
      deletedAt: { $exists: true },
    });
    if (!previous) return NextResponse.json({ error: "Lançamento excluído não encontrado" }, { status: 404 });

    const restored = await Transaction.findOneAndUpdate(
      { _id: id, workspaceId: parsed.data.workspaceId, deletedAt: { $exists: true }, version: previous.version },
      {
        $unset: { deletedAt: 1, deletedBy: 1 },
        $set: { updatedBy: access.session.user!.id },
        $inc: { version: 1 },
      },
      { new: true },
    );
    if (!restored) return NextResponse.json({ error: "O lançamento foi alterado. Atualize a lixeira e tente novamente." }, { status: 409 });

    await AuditLog.create({
      workspaceId: parsed.data.workspaceId,
      userId: access.session.user!.id,
      entity: "transaction",
      entityId: id,
      action: "update",
      previousData: previous.toObject(),
      newData: restored.toObject(),
    });
    return NextResponse.json(restored);
  } catch (error) {
    console.error("Falha ao restaurar lançamento:", error);
    return NextResponse.json({ error: "Erro interno ao restaurar o lançamento" }, { status: 500 });
  }
}
