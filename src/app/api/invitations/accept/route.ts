import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { connectToDatabase } from "@/lib/mongodb";
import { WorkspaceInvitation, WorkspaceMember } from "@/models/core";
import { AuditLog } from "@/models/sync";

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id || !session.user.email) return NextResponse.json({ error: "Entre na conta que recebeu o convite" }, { status: 401 });
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Corpo da requisição inválido" }, { status: 400 });
  }
  const parsed = z.object({ token: z.string().min(32).max(128) }).safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: "Token de convite inválido" }, { status: 400 });

  try {
    await connectToDatabase();
    const tokenHash = createHash("sha256").update(parsed.data.token).digest("hex");
    const invitation = await WorkspaceInvitation.findOne({
      tokenHash,
      email: session.user.email.toLowerCase(),
      acceptedAt: null,
      expiresAt: { $gt: new Date() },
    });
    if (!invitation) return NextResponse.json({ error: "Convite inválido, expirado ou destinado a outro e-mail" }, { status: 404 });

    const previousMembership = await WorkspaceMember.findOne({ workspaceId: invitation.workspaceId, userId: session.user.id }).lean();
    await WorkspaceMember.findOneAndUpdate(
      { workspaceId: invitation.workspaceId, userId: session.user.id },
      { $set: { role: invitation.role, status: "active", invitedBy: invitation.invitedBy, joinedAt: new Date() } },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    );
    invitation.acceptedAt = new Date();
    await invitation.save();
    await AuditLog.create({
      workspaceId: invitation.workspaceId,
      userId: session.user.id,
      entity: "workspaceMember",
      entityId: session.user.id,
      action: previousMembership ? "update" : "create",
      previousData: previousMembership ? { role: previousMembership.role, status: previousMembership.status } : undefined,
      newData: { role: invitation.role, email: session.user.email },
    });
    return NextResponse.json({ accepted: true, workspaceId: String(invitation.workspaceId) });
  } catch (error) {
    console.error("Falha ao aceitar convite:", error);
    return NextResponse.json({ error: "Erro interno ao aceitar o convite" }, { status: 500 });
  }
}
