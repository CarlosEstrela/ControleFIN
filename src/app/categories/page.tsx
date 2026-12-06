import { auth } from "@/auth";
import { CategoryManager } from "@/components/category-manager";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function CategoriesPage() {
  const session = await auth();
  if (!session) redirect("/login");
  return <CategoryManager />;
}
