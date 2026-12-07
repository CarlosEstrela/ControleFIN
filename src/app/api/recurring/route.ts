import { NextResponse } from "next/server";
import { z } from "zod";
import { requireWorkspace } from "@/lib/rbac";
import { createUuid } from "@/lib/uuid";
import { connectToDatabase } from "@/lib/mongodb";
import { Category, CreditCard, RecurringGroup, Transaction } from "@/models/finance";
import { AuditLog } from "@/models/sync";

const schema = z.object({
  workspaceId: z.string().regex(/^[a-f\d]{24}$/i),
  description: z.string().trim().min(2),
  details: z.string().max(2000).optional(),
  amount: z.number().int().positive(),
  type: z.enum(["income", "expense", "investment"]),
  categoryId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  creditCardId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  frequency: z.enum(["weekly", "monthly", "yearly"]),
  startDate: z.string(),
  occurrenceCount: z.number().int().min(2).max(120),
});

function recurrenceDate(startDate: Date, frequency: z.infer<typeof schema>["frequency"], occurrence: number) {
  const date = new Date(startDate);
  if (frequency === "weekly") {
    date.setUTCDate(date.getUTCDate() + occurrence * 7);
    return date;
  }
  const startDay = startDate.getUTCDate();
  const monthOffset = frequency === "monthly" ? occurrence : occurrence * 12;
  const target = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth() + monthOffset, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(startDay, lastDay));
  return target;
}

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get("workspaceId") ?? "";
  const access = await requireWorkspace(workspaceId);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    await connectToDatabase();
    const groups = await RecurringGroup.find({ workspaceId }).sort({ startDate: -1 }).lean();
    return NextResponse.json(groups);
  } catch (error) {
    console.error("Falha ao listar lançamentos recorrentes:", error);
    return NextResponse.json({ error: "Erro ao carregar recorrências" }, { status: 500 });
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
  if (Number.isNaN(Date.parse(parsed.data.startDate))) {
    return NextResponse.json({ error: "Data inicial inválida" }, { status: 400 });
  }
  const access = await requireWorkspace(parsed.data.workspaceId, ["admin", "editor"]);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });

  const groupId = createUuid();
  const userId = access.session.user!.id!;
  try {
    await connectToDatabase();
    if (parsed.data.categoryId) {
      const category = await Category.findOne({ _id: parsed.data.categoryId, workspaceId: parsed.data.workspaceId, type: parsed.data.type }).lean();
      if (!category) return NextResponse.json({ error: "Categoria inválida para este workspace e tipo de lançamento" }, { status: 400 });
    }
    if (parsed.data.creditCardId) {
      if (parsed.data.type !== "expense" || !(await CreditCard.exists({ _id: parsed.data.creditCardId, workspaceId: parsed.data.workspaceId, active: true }))) {
        return NextResponse.json({ error: "Cartão de crédito inválido para este workspace e tipo de lançamento" }, { status: 400 });
      }
    }

    const startDate = new Date(parsed.data.startDate);
    const transactions = Array.from({ length: parsed.data.occurrenceCount }, (_, index) => {
      const transactionDate = recurrenceDate(startDate, parsed.data.frequency, index);
      return {
        _id: createUuid(),
        workspaceId: parsed.data.workspaceId,
        description: parsed.data.description,
        details: parsed.data.details,
        amount: parsed.data.amount,
        type: parsed.data.type,
        categoryId: parsed.data.categoryId,
        creditCardId: parsed.data.creditCardId,
        transactionDate,
        dueDate: transactionDate,
        status: "pending" as const,
        recurringGroupId: groupId,
        recurringNumber: index + 1,
        createdBy: userId,
        updatedBy: userId,
        version: 1,
      };
    });

    const group = await RecurringGroup.create({
      _id: groupId,
      workspaceId: parsed.data.workspaceId,
      description: parsed.data.description,
      details: parsed.data.details,
      amount: parsed.data.amount,
      type: parsed.data.type,
      categoryId: parsed.data.categoryId,
      creditCardId: parsed.data.creditCardId,
      frequency: parsed.data.frequency,
      startDate,
      occurrenceCount: parsed.data.occurrenceCount,
      createdBy: userId,
    });
    await Transaction.insertMany(transactions);
    await AuditLog.create({
      workspaceId: parsed.data.workspaceId,
      userId,
      entity: "recurringGroup",
      entityId: groupId,
      action: "create",
      newData: group.toObject(),
    });
    return NextResponse.json({ group, transactionsCreated: transactions.length }, { status: 201 });
  } catch (error) {
    await Promise.all([
      RecurringGroup.deleteOne({ _id: groupId }),
      Transaction.deleteMany({ recurringGroupId: groupId }),
    ]);
    console.error("Falha ao criar lançamento recorrente:", error);
    return NextResponse.json({ error: "Erro interno ao criar a recorrência" }, { status: 500 });
  }
}
