import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { connectToDatabase } from "@/lib/mongodb";
import { Workspace, WorkspaceMember } from "@/models/core";

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  try {
    await connectToDatabase();
    const memberships = await WorkspaceMember.find({ userId: session.user.id, status: "active" }).lean();
  const workspaces = await Workspace.find({ _id: { $in: memberships.map((item) => item.workspaceId) } }).lean();
  return NextResponse.json(workspaces);
  } catch (error) {
    console.error("Falha ao listar workspaces:", error);
    return NextResponse.json({ error: "Erro ao acessar os workspaces" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const schema = z.object({ name: z.string().min(2), description: z.string().optional() });
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Corpo da requisição inválido" }, { status: 400 });
  }
  const body = schema.safeParse(json);
  if (!body.success) return NextResponse.json({ error: body.error.flatten() }, { status: 400 });
  try {
    await connectToDatabase();
    const workspace = await Workspace.create({ ...body.data, ownerId: session.user.id });
    await WorkspaceMember.create({ workspaceId: workspace._id, userId: session.user.id, role: "admin", status: "active", joinedAt: new Date() });
    return NextResponse.json(workspace, { status: 201 });
  } catch (error) {
    console.error("Falha ao criar workspace:", error);
    return NextResponse.json({ error: "Erro interno ao criar o workspace" }, { status: 500 });
  }
}
