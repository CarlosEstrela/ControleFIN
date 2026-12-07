import { NextResponse } from "next/server";
import { z } from "zod";
import { connectToDatabase } from "@/lib/mongodb";
import { requireWorkspace } from "@/lib/rbac";
import { CreditCard } from "@/models/finance";
import { AuditLog } from "@/models/sync";

type RouteContext = { params: Promise<{ id: string }> };

const updateSchema = z.object({
  workspaceId: z.string().regex(/^[a-f\d]{24}$/i),
  name: z.string().trim().min(2).max(100).optional(),
  limit: z.number().int().nonnegative().optional(),
  closingDay: z.number().int().min(1).max(31).optional(),
  dueDay: z.number().int().min(1).max(31).optional(),
  active: z.boolean().optional(),
}).refine((value) =>
  value.name !== undefined ||
  value.limit !== undefined ||
  value.closingDay !== undefined ||
  value.dueDay !== undefined ||
  value.active !== undefined,
);

export async function PATCH(request: Request, { params }: RouteContext) {
  const { id } = await params;
  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Dados do cartão inválidos" }, { status: 400 });
  const access = await requireWorkspace(parsed.data.workspaceId, ["admin", "editor"]);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    await connectToDatabase();
    const card = await CreditCard.findOne({ _id: id, workspaceId: parsed.data.workspaceId });
    if (!card) return NextResponse.json({ error: "Cartão não encontrado" }, { status: 404 });
    const previous = card.toObject();
    if (parsed.data.name !== undefined) card.name = parsed.data.name;
    if (parsed.data.limit !== undefined) card.limit = parsed.data.limit;
    if (parsed.data.closingDay !== undefined) card.closingDay = parsed.data.closingDay;
    if (parsed.data.dueDay !== undefined) card.dueDay = parsed.data.dueDay;
    if (parsed.data.active !== undefined) card.active = parsed.data.active;
    await card.save();
    await AuditLog.create({
      workspaceId: parsed.data.workspaceId,
      userId: access.session.user!.id,
      entity: "creditCard",
      entityId: String(card._id),
      action: "update",
      previousData: previous,
      newData: card.toObject(),
    });
    return NextResponse.json(card);
  } catch (error) {
    console.error("Falha ao atualizar cartão:", error);
    if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
      return NextResponse.json({ error: "Já existe um cartão com este nome neste workspace" }, { status: 409 });
    }
    return NextResponse.json({ error: "Erro ao atualizar cartão" }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: RouteContext) {
  const { id } = await params;
  const workspaceId = new URL(request.url).searchParams.get("workspaceId") ?? "";
  const access = await requireWorkspace(workspaceId, ["admin", "editor"]);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    await connectToDatabase();
    const card = await CreditCard.findOne({ _id: id, workspaceId });
    if (!card) return NextResponse.json({ error: "Cartão não encontrado" }, { status: 404 });
    if (!card.active) return NextResponse.json({ error: "Este cartão já está removido" }, { status: 409 });
    card.active = false;
    await card.save();
    await AuditLog.create({
      workspaceId,
      userId: access.session.user!.id,
      entity: "creditCard",
      entityId: String(card._id),
      action: "delete",
      previousData: { active: true },
      newData: { active: false },
    });
    return NextResponse.json({ archived: true });
  } catch (error) {
    console.error("Falha ao remover cartão:", error);
    return NextResponse.json({ error: "Erro ao remover cartão" }, { status: 500 });
  }
}
