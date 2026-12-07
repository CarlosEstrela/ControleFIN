import { NextResponse } from "next/server";
import { z } from "zod";
import { connectToDatabase } from "@/lib/mongodb";
import { requireWorkspace } from "@/lib/rbac";
import { CardInvoice, CreditCard, Transaction } from "@/models/finance";
import { invoiceCycle, isValidCardId } from "@/lib/card-invoices";
import { AuditLog } from "@/models/sync";

function monthParams(url: URL) {
  const year = Number(url.searchParams.get("year"));
  const month = Number(url.searchParams.get("month"));
  return Number.isInteger(year) && year >= 2000 && year <= 2200 && Number.isInteger(month) && month >= 1 && month <= 12
    ? { year, month }
    : null;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const workspaceId = url.searchParams.get("workspaceId") ?? "";
  const selected = monthParams(url);
  if (!selected) return NextResponse.json({ error: "Ano ou mês inválido" }, { status: 400 });
  const access = await requireWorkspace(workspaceId);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    await connectToDatabase();
    const cards = await CreditCard.find({ workspaceId }).lean();
    const closingMonths = [
      new Date(Date.UTC(selected.year, selected.month - 2, 1)),
      new Date(Date.UTC(selected.year, selected.month - 1, 1)),
    ];
    const invoices = await Promise.all(cards.map(async (card) => {
      const cardInvoices = [];
      for (const closingMonth of closingMonths) {
        const { periodStart, periodEnd, dueDate } = invoiceCycle(card, closingMonth.getUTCFullYear(), closingMonth.getUTCMonth() + 1);
        if (dueDate.toISOString().slice(0, 7) !== `${selected.year}-${String(selected.month).padStart(2, "0")}`) continue;
        const purchases = await Transaction.find({
          workspaceId,
          creditCardId: card._id,
          type: "expense",
          status: { $ne: "cancelled" },
          deletedAt: { $exists: false },
          transactionDate: { $gte: periodStart, $lte: new Date(periodEnd.getTime() + 24 * 60 * 60 * 1000 - 1) },
        }).sort({ transactionDate: 1 }).lean();
        const invoiceState = await CardInvoice.findOne({ cardId: card._id, periodEnd }).lean();
        const invoice = {
          id: `${card._id}:${periodEnd.toISOString().slice(0, 10)}`,
          cardId: String(card._id),
          cardName: card.name,
          periodStart,
          periodEnd,
          dueDate,
          status: invoiceState?.status ?? "pending",
          paidAt: invoiceState?.paidAt,
          total: purchases.reduce((sum, purchase) => sum + purchase.amount, 0),
          purchases: purchases.map((purchase) => ({
            _id: purchase._id,
            description: purchase.description,
            details: purchase.details,
            amount: purchase.amount,
            type: purchase.type,
            categoryId: purchase.categoryId ? String(purchase.categoryId) : undefined,
            creditCardId: String(purchase.creditCardId),
            workspaceId: String(purchase.workspaceId),
            status: purchase.status,
            transactionDate: purchase.transactionDate,
            dueDate: purchase.dueDate,
            paidAt: purchase.paidAt,
            version: purchase.version,
            recurringNumber: purchase.recurringNumber,
            installmentNumber: purchase.installmentNumber,
          })),
        };
        if (invoice.total > 0 || invoice.status === "paid") cardInvoices.push(invoice);
      }
      return cardInvoices;
    }));
    return NextResponse.json(invoices.flat());
  } catch (error) {
    console.error("Falha ao carregar faturas:", error);
    return NextResponse.json({ error: "Erro ao carregar faturas" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const parsed = z.object({
    workspaceId: z.string().regex(/^[a-f\d]{24}$/i),
    cardId: z.string().regex(/^[a-f\d]{24}$/i),
    periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    status: z.enum(["paid", "pending"]),
  }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Dados da fatura inválidos" }, { status: 400 });
  }
  if (Number.isNaN(Date.parse(parsed.data.periodEnd))) return NextResponse.json({ error: "Data de fechamento inválida" }, { status: 400 });
  const access = await requireWorkspace(parsed.data.workspaceId, ["admin", "editor"]);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    await connectToDatabase();
    const card = await CreditCard.findOne({ _id: parsed.data.cardId, workspaceId: parsed.data.workspaceId }).lean();
    if (!card || !isValidCardId(parsed.data.cardId)) return NextResponse.json({ error: "Cartão não encontrado" }, { status: 404 });
    const submittedPeriodEnd = new Date(parsed.data.periodEnd);
    if (Number.isNaN(submittedPeriodEnd.getTime())) return NextResponse.json({ error: "Data de fechamento inválida" }, { status: 400 });
    const cycle = invoiceCycle(card, submittedPeriodEnd.getUTCFullYear(), submittedPeriodEnd.getUTCMonth() + 1);
    if (submittedPeriodEnd.toISOString().slice(0, 10) !== cycle.periodEnd.toISOString().slice(0, 10)) {
      return NextResponse.json({ error: "A data não corresponde ao fechamento da fatura deste cartão" }, { status: 400 });
    }
    const dueDate = cycle.dueDate;
    const invoice = await CardInvoice.findOneAndUpdate(
      { workspaceId: parsed.data.workspaceId, cardId: parsed.data.cardId, periodEnd: cycle.periodEnd },
      {
        $set: { status: parsed.data.status, paidAt: parsed.data.status === "paid" ? new Date() : null, dueDate, periodStart: cycle.periodStart },
        $setOnInsert: { workspaceId: parsed.data.workspaceId, cardId: parsed.data.cardId, periodEnd: cycle.periodEnd },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    await AuditLog.create({ workspaceId: parsed.data.workspaceId, userId: access.session.user!.id, entity: "cardInvoice", entityId: String(invoice._id), action: "update", newData: { status: invoice.status, periodEnd: cycle.periodEnd } });
    return NextResponse.json({ status: invoice.status, paidAt: invoice.paidAt });
  } catch (error) {
    console.error("Falha ao atualizar fatura:", error);
    return NextResponse.json({ error: "Erro ao atualizar fatura" }, { status: 500 });
  }
}
