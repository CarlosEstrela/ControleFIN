import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { connectToDatabase } from "@/lib/mongodb";
import { requireWorkspace } from "@/lib/rbac";
import { User, WorkspaceInvitation, WorkspaceMember } from "@/models/core";
import { AuditLog } from "@/models/sync";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const { id } = await params;
  const access = await requireWorkspace(id, ["admin"]);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    await connectToDatabase();
    const invitations = await WorkspaceInvitation.find({ workspaceId: id, acceptedAt: null, expiresAt: { $gt: new Date() } })
      .select("email role expiresAt createdAt")
      .sort({ createdAt: -1 })
      .lean();
    return NextResponse.json(invitations);
  } catch (error) {
    console.error("Falha ao listar convites:", error);
    return NextResponse.json({ error: "Erro ao carregar convites" }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: RouteContext) {
  const { id } = await params;
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Corpo da requisição inválido" }, { status: 400 });
  }
  const parsed = z.object({
    email: z.string().email().transform((email) => email.toLowerCase()),
    role: z.enum(["editor", "viewer"]),
  }).safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const access = await requireWorkspace(id, ["admin"]);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });

  try {
    await connectToDatabase();
    const user = await User.findOne({ email: parsed.data.email }).select("_id").lean();
    if (user) {
      const membership = await WorkspaceMember.findOne({ workspaceId: id, userId: user._id });
      if (membership?.status === "active") return NextResponse.json({ error: "Este usuário já participa do workspace" }, { status: 409 });
    }

    await WorkspaceInvitation.deleteMany({ workspaceId: id, email: parsed.data.email, acceptedAt: null });
    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await WorkspaceInvitation.create({
      workspaceId: id,
      email: parsed.data.email,
      role: parsed.data.role,
      tokenHash,
      invitedBy: access.session.user!.id,
      expiresAt,
    });
    await AuditLog.create({
      workspaceId: id,
      userId: access.session.user!.id,
      entity: "workspaceInvitation",
      entityId: `${id}:${parsed.data.email}`,
      action: "create",
      newData: { email: parsed.data.email, role: parsed.data.role, expiresAt },
    });
    const inviteUrl = new URL(`/invitations/accept?token=${encodeURIComponent(token)}`, request.url).toString();
    return NextResponse.json({ email: parsed.data.email, role: parsed.data.role, inviteUrl, expiresInDays: 7 }, { status: 201 });
  } catch (error) {
    console.error("Falha ao criar convite:", error);
    return NextResponse.json({ error: "Erro interno ao criar o convite" }, { status: 500 });
  }
}
