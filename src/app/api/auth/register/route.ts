import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { connectToDatabase } from "@/lib/mongodb";
import { User } from "@/models/core";

const schema = z.object({ name: z.string().min(2), email: z.string().email(), password: z.string().min(6) });

export async function POST(request: Request) {
  const body = schema.safeParse(await request.json());
  if (!body.success) return NextResponse.json({ error: body.error.flatten() }, { status: 400 });
  try {
    await connectToDatabase();
    const email = body.data.email.toLowerCase();
    if (await User.findOne({ email })) return NextResponse.json({ error: "E-mail já cadastrado" }, { status: 409 });
    const user = await User.create({ name: body.data.name, email, passwordHash: await bcrypt.hash(body.data.password, 12) });
    return NextResponse.json({ id: String(user._id), name: user.name, email: user.email }, { status: 201 });
  } catch (error) {
    console.error("Falha ao criar usuário:", error);
    return NextResponse.json({ error: "Erro interno ao criar a conta" }, { status: 500 });
  }
}
