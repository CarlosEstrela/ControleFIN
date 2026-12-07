import { NextResponse } from "next/server";
import { z } from "zod";
import { connectToDatabase } from "@/lib/mongodb";
import { requireWorkspace } from "@/lib/rbac";
import { CreditCard } from "@/models/finance";
import { AuditLog } from "@/models/sync";

const cardInput = z.object({
  name: z.string().trim().min(2).max(100),
  limit: z.number().int().nonnegative(),
  closingDay: z.number().int().min(1).max(31),
  dueDay: z.number().int().min(1).max(31),
});

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get("workspaceId") ?? "";
  const access = await requireWorkspace(workspaceId);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    await connectToDatabase();
    const includeInactive = new URL(request.url).searchParams.get("includeInactive") === "true";
    return NextResponse.json(await CreditCard.find({ workspaceId, ...(includeInactive ? {} : { active: true }) }).sort({ name: 1 }).lean());
  } catch (error) {
    console.error("Falha ao carregar cartões:", error);
    return NextResponse.json({ error: "Erro ao carregar cartões" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const parsed = cardInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Dados do cartão inválidos" }, { status: 400 });
  const workspaceId = new URL(request.url).searchParams.get("workspaceId") ?? "";
  const access = await requireWorkspace(workspaceId, ["admin", "editor"]);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    await connectToDatabase();
    const card = await CreditCard.create({ ...parsed.data, workspaceId });
    await AuditLog.create({ workspaceId, userId: access.session.user!.id, entity: "creditCard", entityId: String(card._id), action: "create", newData: card.toObject() });
    return NextResponse.json(card, { status: 201 });
  } catch (error) {
    console.error("Falha ao criar cartão:", error);
    if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
      return NextResponse.json({ error: "Já existe um cartão com este nome neste workspace" }, { status: 409 });
    }
    return NextResponse.json({ error: "Erro ao criar cartão" }, { status: 500 });
  }
}
