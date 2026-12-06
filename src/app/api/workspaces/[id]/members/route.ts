import { NextResponse } from "next/server";
import { z } from "zod";
import { connectToDatabase } from "@/lib/mongodb";
import { requireWorkspace } from "@/lib/rbac";
import { Workspace, WorkspaceMember } from "@/models/core";
import { AuditLog } from "@/models/sync";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const { id } = await params;
  const access = await requireWorkspace(id);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    await connectToDatabase();
    const members = await WorkspaceMember.find({ workspaceId: id, status: "active" })
      .populate("userId", "name email")
      .lean();
    const owner = await Workspace.findById(id).select("ownerId").lean();
    return NextResponse.json({
      myRole: access.member.role,
      members: members.map((member) => ({
      userId: typeof member.userId === "object" && member.userId !== null && "_id" in member.userId
        ? String(member.userId._id)
        : String(member.userId),
      name: typeof member.userId === "object" && member.userId !== null && "name" in member.userId
        ? member.userId.name
        : "Usuário",
      email: typeof member.userId === "object" && member.userId !== null && "email" in member.userId
        ? member.userId.email
        : "",
      role: member.role,
      isOwner: String(member.userId && typeof member.userId === "object" && "_id" in member.userId ? member.userId._id : member.userId) === String(owner?.ownerId),
      })),
    });
  } catch (error) {
    console.error("Falha ao listar membros do workspace:", error);
    return NextResponse.json({ error: "Erro ao carregar membros" }, { status: 500 });
  }
}

export async function PATCH(request: Request, { params }: RouteContext) {
  const { id } = await params;
  const parsed = z.object({
    userId: z.string().regex(/^[a-f\d]{24}$/i),
    role: z.enum(["admin", "editor", "viewer"]),
  }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Dados de permissão inválidos" }, { status: 400 });
  const access = await requireWorkspace(id, ["admin"]);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    await connectToDatabase();
    const workspace = await Workspace.findById(id).select("ownerId").lean();
    if (String(workspace?.ownerId) === parsed.data.userId && parsed.data.role !== "admin") {
      return NextResponse.json({ error: "O proprietário deve permanecer administrador" }, { status: 400 });
    }
    const member = await WorkspaceMember.findOne({ workspaceId: id, userId: parsed.data.userId, status: "active" });
    if (!member) return NextResponse.json({ error: "Membro não encontrado" }, { status: 404 });
    if (member.role === "admin" && parsed.data.role !== "admin") {
      const admins = await WorkspaceMember.countDocuments({ workspaceId: id, status: "active", role: "admin" });
      if (admins <= 1) return NextResponse.json({ error: "O workspace precisa manter ao menos um administrador" }, { status: 409 });
    }
    const previousRole = member.role;
    member.role = parsed.data.role;
    await member.save();
    await AuditLog.create({
      workspaceId: id,
      userId: access.session.user!.id,
      entity: "workspaceMember",
      entityId: parsed.data.userId,
      action: "update",
      previousData: { role: previousRole },
      newData: { role: member.role },
    });
    return NextResponse.json({ userId: parsed.data.userId, role: member.role });
  } catch (error) {
    console.error("Falha ao alterar permissão de membro:", error);
    return NextResponse.json({ error: "Erro ao atualizar permissões" }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: RouteContext) {
  const { id } = await params;
  const userId = new URL(request.url).searchParams.get("userId") ?? "";
  if (!/^[a-f\d]{24}$/i.test(userId)) return NextResponse.json({ error: "Membro inválido" }, { status: 400 });
  const access = await requireWorkspace(id, ["admin"]);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    await connectToDatabase();
    const workspace = await Workspace.findById(id).select("ownerId").lean();
    if (String(workspace?.ownerId) === userId) return NextResponse.json({ error: "O proprietário não pode ser removido" }, { status: 400 });
    const member = await WorkspaceMember.findOne({ workspaceId: id, userId, status: "active" });
    if (!member) return NextResponse.json({ error: "Membro não encontrado" }, { status: 404 });
    if (member.role === "admin") {
      const admins = await WorkspaceMember.countDocuments({ workspaceId: id, status: "active", role: "admin" });
      if (admins <= 1) return NextResponse.json({ error: "O workspace precisa manter ao menos um administrador" }, { status: 409 });
    }
    const previous = member.toObject();
    member.status = "removed";
    await member.save();
    await AuditLog.create({ workspaceId: id, userId: access.session.user!.id, entity: "workspaceMember", entityId: userId, action: "delete", previousData: previous });
    return NextResponse.json({ removed: true });
  } catch (error) {
    console.error("Falha ao remover membro do workspace:", error);
    return NextResponse.json({ error: "Erro ao remover membro" }, { status: 500 });
  }
}
