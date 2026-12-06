import { auth } from "@/auth";
import { WorkspaceMembers } from "@/components/workspace-members";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function WorkspaceMembersPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session) redirect("/login");
  const { id } = await params;
  return <WorkspaceMembers workspaceId={id} />;
}
