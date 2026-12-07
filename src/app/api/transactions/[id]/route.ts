import { NextResponse } from "next/server";
import { z } from "zod";
import { connectToDatabase } from "@/lib/mongodb";
import { requireWorkspace } from "@/lib/rbac";
import { Category, CreditCard, Transaction } from "@/models/finance";
import { AuditLog } from "@/models/sync";

const schema = z.object({
  workspaceId: z.string().min(1),
  baseVersion: z.number().int().nonnegative(),
  description: z.string().trim().min(2).optional(),
  details: z.string().max(2000).optional(),
  amount: z.number().int().positive().optional(),
  type: z.enum(["income", "expense", "investment"]).optional(),
  categoryId: z.string().regex(/^[a-f\d]{24}$/i).nullable().optional(),
  status: z.enum(["paid", "pending", "cancelled"]).optional(),
  transactionDate: z.string().optional(),
  dueDate: z.string().optional(),
  paidAt: z.string().optional(),
  creditCardId: z.string().regex(/^[a-f\d]{24}$/i).nullable().optional(),
}).strict();

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Corpo da requisição inválido" }, { status: 400 });
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const body = parsed.data;
  const access = await requireWorkspace(body.workspaceId, ["admin", "editor"]);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  for (const date of [body.transactionDate, body.dueDate, body.paidAt]) {
    if (date && Number.isNaN(Date.parse(date))) return NextResponse.json({ error: "Uma ou mais datas informadas são inválidas" }, { status: 400 });
  }
  try {
    await connectToDatabase();
    const current = await Transaction.findOne({ _id: id, workspaceId: body.workspaceId, deletedAt: { $exists: false } });
    if (!current) return NextResponse.json({ error: "Lançamento não encontrado" }, { status: 404 });
    if (body.baseVersion !== current.version) return NextResponse.json({ error: "Conflito de versão", server: current }, { status: 409 });
    const nextType = body.type ?? current.type;
    if ((body.creditCardId ?? (body.creditCardId === null ? undefined : current.creditCardId?.toString())) && body.status === "paid") {
      return NextResponse.json({ error: "Despesas no cartão são pagas ao quitar a fatura, não individualmente" }, { status: 400 });
    }
    if (body.categoryId) {
      const category = await Category.findOne({ _id: body.categoryId, workspaceId: body.workspaceId, type: nextType }).lean();
      if (!category) return NextResponse.json({ error: "Categoria inválida para este workspace e tipo de lançamento" }, { status: 400 });
    }
    const nextCardId = body.creditCardId === undefined ? current.creditCardId?.toString() : body.creditCardId ?? undefined;
    if (nextCardId) {
      if (nextType !== "expense") return NextResponse.json({ error: "Cartão de crédito só pode ser vinculado a despesas" }, { status: 400 });
      const card = await CreditCard.findOne({ _id: nextCardId, workspaceId: body.workspaceId, active: true }).lean();
      if (!card) return NextResponse.json({ error: "Cartão de crédito inválido para este workspace" }, { status: 400 });
    }
    const previous = current.toObject();
    const update: Record<string, unknown> = { updatedBy: access.session.user!.id, version: current.version + 1 };
    const unset: Record<string, 1> = {};
    if (body.description !== undefined) update.description = body.description;
    if (body.details !== undefined) update.details = body.details;
    if (body.amount !== undefined) update.amount = body.amount;
    if (body.type !== undefined) update.type = body.type;
    if (body.status !== undefined) update.status = body.status;
    if (body.categoryId !== undefined) {
      if (body.categoryId === null) unset.categoryId = 1;
      else update.categoryId = body.categoryId;
    }
    if (body.transactionDate !== undefined) update.transactionDate = new Date(body.transactionDate);
    if (body.dueDate !== undefined) update.dueDate = new Date(body.dueDate);
    if (body.paidAt !== undefined) update.paidAt = new Date(body.paidAt);
    else if (body.status === "paid" && current.status !== "paid") update.paidAt = new Date();
    else if (body.status === "pending") unset.paidAt = 1;
    if (body.creditCardId !== undefined) {
      if (body.creditCardId === null) unset.creditCardId = 1;
      else update.creditCardId = body.creditCardId;
    }
    const query: { $set: Record<string, unknown>; $unset?: Record<string, 1> } = { $set: update };
    if (Object.keys(unset).length > 0) query.$unset = unset;
    const transaction = await Transaction.findOneAndUpdate(
      { _id: id, workspaceId: body.workspaceId, version: body.baseVersion, deletedAt: { $exists: false } },
      query,
      { new: true, runValidators: true },
    );
    if (!transaction) {
      const latest = await Transaction.findOne({ _id: id, workspaceId: body.workspaceId, deletedAt: { $exists: false } });
      return NextResponse.json({ error: "Conflito de versão", server: latest }, { status: 409 });
    }
    await AuditLog.create({ workspaceId: body.workspaceId, userId: access.session.user!.id, entity: "transaction", entityId: id, action: "update", previousData: previous, newData: transaction?.toObject() });
    return NextResponse.json(transaction);
  } catch (error) {
    console.error("Falha ao atualizar lançamento:", error);
    return NextResponse.json({ error: "Erro interno ao atualizar o lançamento" }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Corpo da requisição inválido" }, { status: 400 });
  }
  const schema = z.object({
    workspaceId: z.string().min(1),
    baseVersion: z.number().int().nonnegative(),
  }).strict();
  const parsed = schema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const access = await requireWorkspace(parsed.data.workspaceId, ["admin"]);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });

  try {
    await connectToDatabase();
    const current = await Transaction.findOne({ _id: id, workspaceId: parsed.data.workspaceId, deletedAt: { $exists: false } });
    if (!current) return NextResponse.json({ error: "Lançamento não encontrado" }, { status: 404 });
    if (current.version !== parsed.data.baseVersion) {
      return NextResponse.json({ error: "Conflito de versão", server: current }, { status: 409 });
    }

    const deleted = await Transaction.findOneAndUpdate(
      {
      _id: id,
      workspaceId: parsed.data.workspaceId,
      version: parsed.data.baseVersion,
      deletedAt: { $exists: false },
      },
      {
        $set: { deletedAt: new Date(), deletedBy: access.session.user!.id, updatedBy: access.session.user!.id },
        $inc: { version: 1 },
      },
      { new: true },
    );
    if (!deleted) {
      const latest = await Transaction.findOne({ _id: id, workspaceId: parsed.data.workspaceId });
      return NextResponse.json(
        latest ? { error: "Conflito de versão", server: latest } : { error: "Lançamento não encontrado" },
        { status: latest ? 409 : 404 },
      );
    }
    await AuditLog.create({
      workspaceId: parsed.data.workspaceId,
      userId: access.session.user!.id,
      entity: "transaction",
      entityId: id,
      action: "delete",
      previousData: current.toObject(),
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Falha ao excluir lançamento:", error);
    return NextResponse.json({ error: "Erro interno ao excluir o lançamento" }, { status: 500 });
  }
}
