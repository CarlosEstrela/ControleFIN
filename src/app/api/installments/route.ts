import { NextResponse } from "next/server";
import { z } from "zod";
import { requireWorkspace } from "@/lib/rbac";
import { connectToDatabase } from "@/lib/mongodb";
import { firstInstallmentDueDate } from "@/lib/card-invoices";
import { createUuid } from "@/lib/uuid";
import { Category, CreditCard, InstallmentGroup, Transaction } from "@/models/finance";
import { AuditLog, SyncOperation } from "@/models/sync";

const schema = z.object({
  workspaceId: z.string().min(1),
  id: z.string().uuid().optional(),
  operationId: z.string().uuid().optional(),
  description: z.string().trim().min(2),
  details: z.string().max(2000).optional(),
  totalAmount: z.number().int().positive(),
  totalInstallments: z.number().int().min(2).max(120),
  purchaseDate: z.string(),
  firstDueDate: z.string(),
  categoryId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  paymentMethodId: z.string().optional(),
  creditCardId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
});

function installmentDate(firstDueDate: Date, index: number, dueDay?: number) {
  const day = dueDay ?? firstDueDate.getUTCDate();
  const monthStart = new Date(Date.UTC(firstDueDate.getUTCFullYear(), firstDueDate.getUTCMonth() + index, 1));
  const lastDay = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0)).getUTCDate();
  monthStart.setUTCDate(Math.min(day, lastDay));
  return monthStart;
}

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get("workspaceId") ?? "";
  const access = await requireWorkspace(workspaceId);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    await connectToDatabase();
    const groups = await InstallmentGroup.find({ workspaceId }).sort({ firstDueDate: 1 }).lean();
    return NextResponse.json(groups);
  } catch (error) {
    console.error("Falha ao listar parcelamentos:", error);
    return NextResponse.json({ error: "Erro ao carregar os parcelamentos" }, { status: 500 });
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
  if (Number.isNaN(Date.parse(parsed.data.purchaseDate)) || Number.isNaN(Date.parse(parsed.data.firstDueDate))) {
    return NextResponse.json({ error: "Uma ou mais datas informadas são inválidas" }, { status: 400 });
  }
  const access = await requireWorkspace(parsed.data.workspaceId, ["admin", "editor"]);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });

  const groupId = parsed.data.id ?? createUuid();
  const userId = access.session.user!.id!;
  let selectedCard: { closingDay: number; dueDay: number } | null = null;
  try {
    await connectToDatabase();
    if (parsed.data.operationId) {
      const previous = await SyncOperation.findById(parsed.data.operationId).lean();
      if (previous) {
        const sameOwner = previous.workspaceId.toString() === parsed.data.workspaceId && previous.userId.toString() === userId;
        if (!sameOwner) return NextResponse.json({ error: "ID de operação inválido" }, { status: 409 });
        return NextResponse.json({ groupId: previous.entityId, duplicated: true });
      }
    }
    if (parsed.data.categoryId) {
      const category = await Category.findOne({ _id: parsed.data.categoryId, workspaceId: parsed.data.workspaceId, type: "expense" }).lean();
      if (!category) return NextResponse.json({ error: "Categoria inválida para este workspace" }, { status: 400 });
    }
    if (parsed.data.creditCardId) {
      selectedCard = await CreditCard.findOne({
        _id: parsed.data.creditCardId,
        workspaceId: parsed.data.workspaceId,
        active: true,
      }).select({ closingDay: 1, dueDay: 1 }).lean();
      if (!selectedCard) return NextResponse.json({ error: "Cartão de crédito inválido para este workspace" }, { status: 400 });
    }
  } catch (error) {
    console.error("Falha ao validar parcelamento:", error);
    return NextResponse.json({ error: "Erro ao validar os dados do parcelamento" }, { status: 500 });
  }
  const purchaseDate = new Date(parsed.data.purchaseDate);
  const firstDueDate = selectedCard
    ? firstInstallmentDueDate(selectedCard, purchaseDate)
    : new Date(parsed.data.firstDueDate);
  const baseAmount = Math.floor(parsed.data.totalAmount / parsed.data.totalInstallments);
  const remainder = parsed.data.totalAmount % parsed.data.totalInstallments;
  const transactions = Array.from({ length: parsed.data.totalInstallments }, (_, index) => {
    const dueDate = installmentDate(firstDueDate, index, selectedCard?.dueDay);
    const amount = baseAmount + (index < remainder ? 1 : 0);
    return {
      _id: createUuid(),
      workspaceId: parsed.data.workspaceId,
      description: `${parsed.data.description} (${index + 1}/${parsed.data.totalInstallments})`,
      details: parsed.data.details,
      amount,
      type: "expense" as const,
      categoryId: parsed.data.categoryId,
      paymentMethodId: parsed.data.paymentMethodId,
      creditCardId: parsed.data.creditCardId,
      transactionDate: dueDate,
      dueDate,
      status: "pending" as const,
      installmentGroupId: groupId,
      installmentNumber: index + 1,
      createdBy: userId,
      updatedBy: userId,
      version: 1,
    };
  });

  try {
    const group = await InstallmentGroup.create({
      _id: groupId,
      ...parsed.data,
      purchaseDate,
      firstDueDate,
      installmentAmount: baseAmount,
      createdBy: userId,
    });
    await Transaction.insertMany(transactions);
    await AuditLog.create({
      workspaceId: parsed.data.workspaceId,
      userId,
      entity: "installmentGroup",
      entityId: groupId,
      action: "create",
      newData: group.toObject(),
    });
    if (parsed.data.operationId) {
      await SyncOperation.create({
        _id: parsed.data.operationId,
        workspaceId: parsed.data.workspaceId,
        userId,
        operation: "create",
        entity: "installmentGroup",
        entityId: groupId,
        result: "success",
      });
    }
    return NextResponse.json({ group, installmentsCreated: transactions.length }, { status: 201 });
  } catch (error) {
    await Promise.all([
      InstallmentGroup.deleteOne({ _id: groupId }),
      Transaction.deleteMany({ installmentGroupId: groupId }),
    ]);
    console.error("Falha ao criar parcelamento:", error);
    return NextResponse.json({ error: "Erro ao gerar o parcelamento" }, { status: 500 });
  }
}
