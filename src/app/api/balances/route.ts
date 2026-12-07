import { NextResponse } from "next/server";
import { requireWorkspace } from "@/lib/rbac";
import { connectToDatabase } from "@/lib/mongodb";
import { CardInvoice, CreditCard, Transaction, MonthlyBalance } from "@/models/finance";
import { invoiceCycle } from "@/lib/card-invoices";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const workspaceId = searchParams.get("workspaceId") ?? "";
  const year = Number(searchParams.get("year") ?? new Date().getFullYear());
  const month = Number(searchParams.get("month") ?? new Date().getMonth() + 1);
  if (!Number.isInteger(year) || year < 2000 || year > 2200 || !Number.isInteger(month) || month < 1 || month > 12) {
    return NextResponse.json({ error: "Ano ou mês inválido" }, { status: 400 });
  }
  const access = await requireWorkspace(workspaceId);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  await connectToDatabase();
  const selectedMonth = `${year}-${String(month).padStart(2, "0")}`;
  const [allTransactions, balances] = await Promise.all([
    Transaction.find({ workspaceId, status: { $ne: "cancelled" }, deletedAt: { $exists: false } }).lean(),
    MonthlyBalance.find({ workspaceId, year: { $lte: year } }).lean(),
  ]);
  const cards = await CreditCard.find({ workspaceId }).lean();
  const cardTransactions = allTransactions.filter((item) => item.creditCardId);
  const cardInvoices = await CardInvoice.find({ workspaceId }).lean();
  const invoiceStatus = new Map(cardInvoices.map((invoice) => [`${String(invoice.cardId)}:${new Date(invoice.periodEnd).toISOString().slice(0, 10)}`, invoice.status]));
  const effectiveDate = (item: (typeof allTransactions)[number]) => item.dueDate ?? item.transactionDate;
  const monthOf = (date: Date) => date.toISOString().slice(0, 7);
  const transactions = allTransactions.filter((item) => !item.creditCardId && monthOf(effectiveDate(item)) === selectedMonth);
  const paid = transactions.filter((item) => item.status === "paid");
  const income = paid.filter((item) => item.type === "income").reduce((sum, item) => sum + item.amount, 0);
  const expense = paid.filter((item) => item.type === "expense").reduce((sum, item) => sum + item.amount, 0);
  const investment = paid.filter((item) => item.type === "investment").reduce((sum, item) => sum + item.amount, 0);
  const pendingTransactions = transactions.filter((item) => item.status === "pending");
  const pendingIncome = pendingTransactions.filter((item) => item.type === "income").reduce((sum, item) => sum + item.amount, 0);
  const pendingExpense = pendingTransactions.filter((item) => item.type === "expense").reduce((sum, item) => sum + item.amount, 0);
  const pendingInvestment = pendingTransactions.filter((item) => item.type === "investment").reduce((sum, item) => sum + item.amount, 0);
  const history = allTransactions.filter((item) => !item.creditCardId && item.status === "paid" && monthOf(effectiveDate(item)) < selectedMonth);
  const historicalCashFlow = history.reduce((sum, item) => {
    const sign = item.type === "income" ? 1 : -1;
    return sum + sign * item.amount;
  }, 0);
  const previousAdjustments = balances
    .filter((item) => item.year < year || (item.year === year && item.month < month))
    .reduce((sum, item) => sum + item.manualAdjustment, 0);
  const balance = balances.find((item) => item.year === year && item.month === month);
  const invoiceGroups = new Map<string, { cardId: string; periodStart: Date; periodEnd: Date; dueDate: Date; amount: number }>();
  const cycleForDate = (card: (typeof cards)[number], purchaseDate: Date) => {
    const purchaseMonth = new Date(Date.UTC(purchaseDate.getUTCFullYear(), purchaseDate.getUTCMonth(), 1));
    for (let offset = 0; offset <= 1; offset += 1) {
      const closingMonth = new Date(Date.UTC(purchaseMonth.getUTCFullYear(), purchaseMonth.getUTCMonth() + offset, 1));
      const cycle = invoiceCycle(card, closingMonth.getUTCFullYear(), closingMonth.getUTCMonth() + 1);
      if (purchaseDate >= cycle.periodStart && purchaseDate <= new Date(cycle.periodEnd.getTime() + 24 * 60 * 60 * 1000 - 1)) return cycle;
    }
    return null;
  };
  for (const transaction of cardTransactions) {
    const card = cards.find((item) => String(item._id) === String(transaction.creditCardId));
    if (!card || transaction.type !== "expense") continue;
    const cycle = cycleForDate(card, transaction.transactionDate);
    if (!cycle) continue;
    const key = `${String(card._id)}:${cycle.periodEnd.toISOString().slice(0, 10)}`;
    const current = invoiceGroups.get(key);
    if (current) current.amount += transaction.amount;
    else invoiceGroups.set(key, { cardId: String(card._id), ...cycle, amount: transaction.amount });
  }
  let historicalInvoicePayments = 0;
  let monthPaidInvoiceAmount = 0;
  let monthPendingInvoiceAmount = 0;
  for (const [key, invoice] of invoiceGroups) {
    const status = invoiceStatus.get(key) ?? "pending";
    if (monthOf(invoice.dueDate) < selectedMonth && status === "paid") historicalInvoicePayments += invoice.amount;
    if (monthOf(invoice.dueDate) === selectedMonth) {
      if (status === "paid") monthPaidInvoiceAmount += invoice.amount;
      else monthPendingInvoiceAmount += invoice.amount;
    }
  }
  const opening = historicalCashFlow - historicalInvoicePayments + previousAdjustments;
  const adjustment = balance?.manualAdjustment ?? 0;
  const currentBalance = opening + adjustment + income - expense - investment - monthPaidInvoiceAmount;
  const pendingOutflow = pendingExpense + pendingInvestment + monthPendingInvoiceAmount;
  const predictedBalance = currentBalance + pendingIncome - pendingOutflow;
  return NextResponse.json({
    openingBalance: opening + adjustment,
    currentBalance,
    predictedBalance,
    paidIncome: income,
    paidExpense: expense + monthPaidInvoiceAmount,
    paidInvestment: investment,
    pendingIncome,
    pendingExpense: pendingExpense + monthPendingInvoiceAmount,
    pendingInvestment,
    balanceVersion: balance?.version ?? 0,
  });
}
