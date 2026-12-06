import { NextResponse } from "next/server";
import { z } from "zod";
import { requireWorkspace } from "@/lib/rbac";
import { connectToDatabase } from "@/lib/mongodb";
import { Category } from "@/models/finance";

const schema = z.object({
  workspaceId: z.string().min(1),
  name: z.string().trim().min(2).max(60),
  type: z.enum(["income", "expense", "investment"]),
});

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get("workspaceId") ?? "";
  const access = await requireWorkspace(workspaceId);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    await connectToDatabase();
    const categories = await Category.find({ workspaceId }).sort({ type: 1, name: 1 }).lean();
    return NextResponse.json(categories);
  } catch (error) {
    console.error("Falha ao listar categorias:", error);
    return NextResponse.json({ error: "Erro ao carregar categorias" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Corpo da requisição inválido" }, { status: 400 });
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const access = await requireWorkspace(parsed.data.workspaceId, ["admin", "editor"]);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    await connectToDatabase();
    const category = await Category.create(parsed.data);
    return NextResponse.json(category, { status: 201 });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
      return NextResponse.json({ error: "Esta categoria já existe para o tipo selecionado" }, { status: 409 });
    }
    console.error("Falha ao criar categoria:", error);
    return NextResponse.json({ error: "Erro interno ao criar a categoria" }, { status: 500 });
  }
}
