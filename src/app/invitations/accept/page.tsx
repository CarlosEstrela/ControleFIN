import { auth } from "@/auth";
import { InvitationAcceptance } from "@/components/invitation-acceptance";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function AcceptInvitationPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  if (!token) redirect("/workspaces");
  const session = await auth();
  if (!session) {
    const callbackUrl = `/invitations/accept?token=${encodeURIComponent(token)}`;
    redirect(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
  }
  return <InvitationAcceptance token={token} />;
}
