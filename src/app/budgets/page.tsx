import { auth } from "@/auth";
import { BudgetManager } from "@/components/budget-manager";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function BudgetsPage() {
  const session = await auth();
  if (!session) redirect("/login");
  return <BudgetManager />;
}
