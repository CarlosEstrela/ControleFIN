import { NextResponse } from "next/server";
import { z } from "zod";
import { requireWorkspace } from "@/lib/rbac";
import { connectToDatabase } from "@/lib/mongodb";
import { Budget, Category } from "@/models/finance";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const workspaceId = searchParams.get("workspaceId") ?? "";
  const year = Number(searchParams.get("year"));
  const month = Number(searchParams.get("month"));
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return NextResponse.json({ error: "Ano ou mês inválido" }, { status: 400 });
  }
  const access = await requireWorkspace(workspaceId);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    await connectToDatabase();
    const budgets = await Budget.find({ workspaceId, year, month }).sort({ categoryId: 1 }).lean();
    return NextResponse.json(budgets);
  } catch (error) {
    console.error("Falha ao listar orçamentos:", error);
    return NextResponse.json({ error: "Erro ao carregar orçamentos" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Corpo da requisição inválido" }, { status: 400 });
  }
  const parsed = z.object({
    workspaceId: z.string().min(1),
    year: z.number().int().min(2000).max(2200),
    month: z.number().int().min(1).max(12),
    categoryId: z.string().regex(/^[a-f\d]{24}$/i),
    plannedAmount: z.number().int().min(0),
    spendingLimit: z.number().int().min(0).optional(),
  }).safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const access = await requireWorkspace(parsed.data.workspaceId, ["admin", "editor"]);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    await connectToDatabase();
    const category = await Category.findOne({ _id: parsed.data.categoryId, workspaceId: parsed.data.workspaceId, type: "expense" }).lean();
    if (!category) return NextResponse.json({ error: "Categoria inválida para este workspace" }, { status: 400 });
    const budget = await Budget.findOneAndUpdate(
      { workspaceId: parsed.data.workspaceId, year: parsed.data.year, month: parsed.data.month, categoryId: parsed.data.categoryId },
      {
        $set: {
          plannedAmount: parsed.data.plannedAmount,
          ...(parsed.data.spendingLimit === undefined ? {} : { spendingLimit: parsed.data.spendingLimit }),
        },
        ...(parsed.data.spendingLimit === undefined ? { $unset: { spendingLimit: 1 } } : {}),
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    );
    return NextResponse.json(budget, { status: 200 });
  } catch (error) {
    console.error("Falha ao salvar orçamento:", error);
    return NextResponse.json({ error: "Erro interno ao salvar o orçamento" }, { status: 500 });
  }
}
