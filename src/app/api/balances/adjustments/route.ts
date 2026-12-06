import { NextResponse } from "next/server";
import { z } from "zod";
import { requireWorkspace } from "@/lib/rbac";
import { connectToDatabase } from "@/lib/mongodb";
import { MonthlyBalance } from "@/models/finance";
import { AuditLog } from "@/models/sync";

export async function POST(request: Request) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Corpo da requisição inválido" }, { status: 400 });
  }
  const body = z.object({ workspaceId: z.string(), year: z.number().int(), month: z.number().int().min(1).max(12), amount: z.number().int(), baseVersion: z.number().int().nonnegative() }).safeParse(json);
  if (!body.success) return NextResponse.json({ error: body.error.flatten() }, { status: 400 });
  const access = await requireWorkspace(body.data.workspaceId, ["admin"]);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  await connectToDatabase();
  const current = await MonthlyBalance.findOne({ workspaceId: body.data.workspaceId, year: body.data.year, month: body.data.month });
  if ((current?.version ?? 0) !== body.data.baseVersion) return NextResponse.json({ error: "Conflito de versão", server: current }, { status: 409 });
  const balance = await MonthlyBalance.findOneAndUpdate(
    { workspaceId: body.data.workspaceId, year: body.data.year, month: body.data.month },
    { $set: { manualAdjustment: body.data.amount, mode: "manual", openingBalance: current?.openingBalance ?? 0, updatedBy: access.session.user!.id, version: (current?.version ?? 0) + 1 } },
    { upsert: true, new: true, runValidators: true },
  );
  await AuditLog.create({ workspaceId: body.data.workspaceId, userId: access.session.user!.id, entity: "monthlyBalance", entityId: String(balance._id), action: "update", previousData: current?.toObject(), newData: balance.toObject() });
  return NextResponse.json(balance);
}
