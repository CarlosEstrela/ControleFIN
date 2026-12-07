import { NextResponse } from "next/server";
import { requireWorkspace } from "@/lib/rbac";
import { connectToDatabase } from "@/lib/mongodb";
import { Transaction, MonthlyBalance } from "@/models/finance";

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
  const effectiveDate = (item: (typeof allTransactions)[number]) => item.dueDate ?? item.transactionDate;
  const monthOf = (date: Date) => date.toISOString().slice(0, 7);
  const transactions = allTransactions.filter((item) => monthOf(effectiveDate(item)) === selectedMonth);
  const paid = transactions.filter((item) => item.status === "paid");
  const income = paid.filter((item) => item.type === "income").reduce((sum, item) => sum + item.amount, 0);
  const expense = paid.filter((item) => item.type === "expense").reduce((sum, item) => sum + item.amount, 0);
  const investment = paid.filter((item) => item.type === "investment").reduce((sum, item) => sum + item.amount, 0);
  const pendingTransactions = transactions.filter((item) => item.status === "pending");
  const pendingIncome = pendingTransactions.filter((item) => item.type === "income").reduce((sum, item) => sum + item.amount, 0);
  const pendingExpense = pendingTransactions.filter((item) => item.type === "expense").reduce((sum, item) => sum + item.amount, 0);
  const pendingInvestment = pendingTransactions.filter((item) => item.type === "investment").reduce((sum, item) => sum + item.amount, 0);
  const history = allTransactions.filter((item) => item.status === "paid" && monthOf(effectiveDate(item)) < selectedMonth);
  const historicalCashFlow = history.reduce((sum, item) => {
    const sign = item.type === "income" ? 1 : -1;
    return sum + sign * item.amount;
  }, 0);
  const previousAdjustments = balances
    .filter((item) => item.year < year || (item.year === year && item.month < month))
    .reduce((sum, item) => sum + item.manualAdjustment, 0);
  const balance = balances.find((item) => item.year === year && item.month === month);
  const opening = historicalCashFlow + previousAdjustments;
  const adjustment = balance?.manualAdjustment ?? 0;
  const currentBalance = opening + adjustment + income - expense - investment;
  const pendingOutflow = pendingExpense + pendingInvestment;
  const predictedBalance = currentBalance + pendingIncome - pendingOutflow;
  return NextResponse.json({
    openingBalance: opening + adjustment,
    currentBalance,
    predictedBalance,
    paidIncome: income,
    paidExpense: expense,
    paidInvestment: investment,
    pendingIncome,
    pendingExpense,
    pendingInvestment,
    balanceVersion: balance?.version ?? 0,
  });
}
