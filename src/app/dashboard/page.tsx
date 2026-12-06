import { auth } from "@/auth";
import { FinanceApp } from "@/components/finance-app";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await auth();
  if (!session) redirect("/login");
  return <FinanceApp view="dashboard" />;
}
