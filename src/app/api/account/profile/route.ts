import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { auth } from "@/auth";
import { connectToDatabase } from "@/lib/mongodb";
import { User } from "@/models/core";

const updateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  currentPassword: z.string().min(6).max(128).optional(),
  newPassword: z.string().min(6).max(128).optional(),
}).strict().refine(
  (value) => value.name !== undefined || value.newPassword !== undefined,
  "Informe o nome ou uma nova senha",
).refine(
  (value) => value.newPassword === undefined || value.currentPassword !== undefined,
  "Informe sua senha atual para alterá-la",
);

export async function PATCH(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Corpo da requisição inválido" }, { status: 400 });
  }

  const parsed = updateSchema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Dados da conta inválidos" }, { status: 400 });

  try {
    await connectToDatabase();
    const user = await User.findById(session.user.id);
    if (!user) return NextResponse.json({ error: "Conta não encontrada" }, { status: 404 });

    if (parsed.data.newPassword) {
      if (!parsed.data.currentPassword) {
        return NextResponse.json({ error: "Informe sua senha atual para alterá-la" }, { status: 400 });
      }
      const passwordMatches = await bcrypt.compare(parsed.data.currentPassword, user.passwordHash);
      if (!passwordMatches) return NextResponse.json({ error: "Senha atual incorreta" }, { status: 400 });
      if (await bcrypt.compare(parsed.data.newPassword, user.passwordHash)) {
        return NextResponse.json({ error: "A nova senha deve ser diferente da senha atual" }, { status: 400 });
      }
      user.passwordHash = await bcrypt.hash(parsed.data.newPassword, 12);
    }

    if (parsed.data.name !== undefined) user.name = parsed.data.name;
    await user.save();

    return NextResponse.json({
      name: user.name,
      email: user.email,
      updatedAt: user.updatedAt,
    });
  } catch (error) {
    console.error("Falha ao atualizar o perfil da conta:", error);
    return NextResponse.json({ error: "Erro interno ao atualizar a conta" }, { status: 500 });
  }
}
