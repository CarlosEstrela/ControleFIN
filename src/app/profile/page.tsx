import { auth } from "@/auth";
import { ProfileManager } from "@/components/profile-manager";
import { connectToDatabase } from "@/lib/mongodb";
import { User } from "@/models/core";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  await connectToDatabase();
  const user = await User.findById(session.user.id).select("name email").lean();
  if (!user) redirect("/login");

  return <ProfileManager name={user.name} email={user.email} />;
}
