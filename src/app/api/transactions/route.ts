import { NextResponse } from "next/server";
import { z } from "zod";
import { requireWorkspace } from "@/lib/rbac";
import { createUuid } from "@/lib/uuid";
import { connectToDatabase } from "@/lib/mongodb";
import { Category, CreditCard, Transaction } from "@/models/finance";
import { AuditLog, SyncOperation } from "@/models/sync";

const schema = z.object({
  workspaceId: z.string(), id: z.string().optional(), description: z.string().min(2), details: z.string().max(2000).optional(), amount: z.number().int().positive(),
  type: z.enum(["income", "expense", "investment"]), categoryId: z.string().regex(/^[a-f\d]{24}$/i).optional(), subcategoryId: z.string().optional(),
  paymentMethodId: z.string().optional(), transactionDate: z.string(), dueDate: z.string().optional(), paidAt: z.string().optional(),
  creditCardId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  status: z.enum(["paid", "pending", "cancelled"]), operationId: z.string().optional(),
});

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const workspaceId = searchParams.get("workspaceId") ?? "";
  const access = await requireWorkspace(workspaceId);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    await connectToDatabase();
    const transactions = await Transaction.find({ workspaceId, deletedAt: { $exists: false } }).sort({ dueDate: -1, transactionDate: -1 }).lean();
    return NextResponse.json(transactions);
  } catch (error) {
    console.error("Falha ao listar lançamentos:", error);
    return NextResponse.json({ error: "Erro ao carregar os lançamentos" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Corpo da requisição inválido" }, { status: 400 });
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  if (Number.isNaN(Date.parse(parsed.data.transactionDate)) || (parsed.data.dueDate && Number.isNaN(Date.parse(parsed.data.dueDate))) || (parsed.data.paidAt && Number.isNaN(Date.parse(parsed.data.paidAt)))) {
    return NextResponse.json({ error: "Uma ou mais datas informadas são inválidas" }, { status: 400 });
  }
  const access = await requireWorkspace(parsed.data.workspaceId, ["admin", "editor"]);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    await connectToDatabase();
    if (parsed.data.categoryId) {
      const category = await Category.findOne({ _id: parsed.data.categoryId, workspaceId: parsed.data.workspaceId, type: parsed.data.type }).lean();
      if (!category) return NextResponse.json({ error: "Categoria inválida para este workspace e tipo de lançamento" }, { status: 400 });
    }
    if (parsed.data.creditCardId) {
      if (parsed.data.type !== "expense") return NextResponse.json({ error: "Cartão de crédito só pode ser vinculado a despesas" }, { status: 400 });
      const card = await CreditCard.findOne({ _id: parsed.data.creditCardId, workspaceId: parsed.data.workspaceId, active: true }).lean();
      if (!card) return NextResponse.json({ error: "Cartão de crédito inválido para este workspace" }, { status: 400 });
    }
    if (parsed.data.operationId) {
      const existing = await SyncOperation.findById(parsed.data.operationId).lean();
      if (existing) {
        if (existing.workspaceId.toString() !== parsed.data.workspaceId || existing.userId.toString() !== access.session.user!.id) {
          return NextResponse.json({ error: "ID de operação inválido" }, { status: 409 });
        }
        return NextResponse.json({ id: existing.entityId, duplicated: true });
      }
    }
    const id = parsed.data.id ?? createUuid();
    const userId = access.session.user!.id!;
    const payload = {
      ...parsed.data,
      status: parsed.data.creditCardId ? "pending" as const : parsed.data.status,
      paidAt: parsed.data.creditCardId ? undefined : parsed.data.paidAt ? new Date(parsed.data.paidAt) : undefined,
      _id: id,
      transactionDate: new Date(parsed.data.transactionDate),
      dueDate: parsed.data.dueDate ? new Date(parsed.data.dueDate) : undefined,
      createdBy: userId,
      updatedBy: userId,
      version: 1,
    };
    delete (payload as Partial<typeof payload>).operationId;
    delete (payload as Partial<typeof payload>).id;
    const transaction = await Transaction.create(payload);
    await AuditLog.create({ workspaceId: parsed.data.workspaceId, userId, entity: "transaction", entityId: id, action: "create", newData: transaction.toObject() });
    if (parsed.data.operationId) await SyncOperation.create({ _id: parsed.data.operationId, workspaceId: parsed.data.workspaceId, userId, operation: "create", entity: "transaction", entityId: id, result: "success" });
    return NextResponse.json(transaction, { status: 201 });
  } catch (error) {
    console.error("Falha ao criar lançamento:", error);
    return NextResponse.json({ error: "Erro interno ao criar o lançamento" }, { status: 500 });
  }
}
