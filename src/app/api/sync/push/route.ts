import { NextResponse } from "next/server";
import { z } from "zod";
import { requireWorkspace } from "@/lib/rbac";
import { connectToDatabase } from "@/lib/mongodb";
import { Category, CreditCard, InstallmentGroup, Transaction } from "@/models/finance";
import { AuditLog, SyncOperation } from "@/models/sync";

const operationSchema = z.object({
  id: z.string().uuid(),
  entity: z.string(),
  entityId: z.string().uuid(),
  operation: z.enum(["create", "update", "delete"]),
  payload: z.record(z.string(), z.unknown()),
  baseVersion: z.number().int().nullable().optional(),
});

const requestSchema = z.object({
  workspaceId: z.string().regex(/^[a-f\d]{24}$/i),
  operations: z.array(operationSchema).max(100),
});

const transactionCreateSchema = z.object({
  description: z.string().trim().min(2),
  details: z.string().max(2000).optional(),
  amount: z.number().int().positive(),
  type: z.enum(["income", "expense", "investment"]),
  categoryId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  creditCardId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  subcategoryId: z.string().optional(),
  paymentMethodId: z.string().optional(),
  transactionDate: z.string(),
  dueDate: z.string().optional(),
  paidAt: z.string().optional(),
  status: z.enum(["paid", "pending", "cancelled"]),
});

const transactionUpdateSchema = transactionCreateSchema.partial().extend({
  categoryId: z.string().regex(/^[a-f\d]{24}$/i).nullable().optional(),
  creditCardId: z.string().regex(/^[a-f\d]{24}$/i).nullable().optional(),
}).refine((value) => Object.keys(value).length > 0, "Informe ao menos um campo para atualizar");
const installmentCreateSchema = z.object({
  description: z.string().trim().min(2),
  details: z.string().max(2000).optional(),
  totalAmount: z.number().int().positive(),
  totalInstallments: z.number().int().min(2).max(120),
  purchaseDate: z.string(),
  firstDueDate: z.string(),
  categoryId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  creditCardId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  installmentIds: z.array(z.string().uuid()).min(2).max(120),
});

function installmentDate(firstDueDate: Date, index: number) {
  const day = firstDueDate.getUTCDate();
  const date = new Date(Date.UTC(firstDueDate.getUTCFullYear(), firstDueDate.getUTCMonth() + index, 1));
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date;
}

export async function POST(request: Request) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Corpo da requisição inválido" }, { status: 400 });
  }
  const parsed = requestSchema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const allowedRoles = parsed.data.operations.some((operation) => operation.operation === "delete")
    ? ["admin"] as const
    : ["admin", "editor"] as const;
  const access = await requireWorkspace(parsed.data.workspaceId, [...allowedRoles]);
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });

  try {
    await connectToDatabase();
  } catch (error) {
    console.error("Falha ao conectar durante sincronização:", error);
    return NextResponse.json({ error: "Não foi possível conectar ao banco para sincronizar" }, { status: 503 });
  }

  const userId = access.session.user!.id!;
  const results: Array<{ id: string; result: "success" | "conflict" | "rejected" | "error"; message?: string; duplicated?: boolean; server?: unknown }> = [];
  for (const operation of parsed.data.operations) {
    try {
      const previousOperation = await SyncOperation.findById(operation.id).lean();
      if (previousOperation) {
        const sameOwner = previousOperation.workspaceId.toString() === parsed.data.workspaceId && previousOperation.userId.toString() === userId;
        if (!sameOwner) {
          results.push({ id: operation.id, result: "rejected", message: "ID de operação inválido" });
        } else {
          results.push({ id: operation.id, result: previousOperation.result, duplicated: true });
        }
        continue;
      }

      let result: "success" | "conflict" | "rejected" = "rejected";
      let message = "Tipo de entidade não suportado";
      let server: unknown;
      if (operation.entity === "installmentGroup" && operation.operation === "create") {
        const payload = installmentCreateSchema.safeParse(operation.payload);
        if (!payload.success || payload.data.installmentIds.length !== payload.data.totalInstallments) {
          message = "Dados do parcelamento inválidos";
        } else if ([payload.data.purchaseDate, payload.data.firstDueDate].some((date) => Number.isNaN(Date.parse(date)))) {
          message = "Uma ou mais datas informadas são inválidas";
        } else if (await InstallmentGroup.exists({ _id: operation.entityId, workspaceId: parsed.data.workspaceId })) {
          result = "conflict";
          message = "O parcelamento já existe no servidor";
        } else if (payload.data.categoryId && !(await Category.exists({ _id: payload.data.categoryId, workspaceId: parsed.data.workspaceId, type: "expense" }))) {
          message = "Categoria inválida para este workspace";
        } else if (payload.data.creditCardId && !(await CreditCard.exists({ _id: payload.data.creditCardId, workspaceId: parsed.data.workspaceId, active: true }))) {
          message = "Cartão de crédito inválido para este workspace";
        } else {
          const baseAmount = Math.floor(payload.data.totalAmount / payload.data.totalInstallments);
          const remainder = payload.data.totalAmount % payload.data.totalInstallments;
          const firstDueDate = new Date(payload.data.firstDueDate);
          const transactions = payload.data.installmentIds.map((id, index) => {
            const dueDate = installmentDate(firstDueDate, index);
            return {
              _id: id,
              workspaceId: parsed.data.workspaceId,
              description: `${payload.data.description} (${index + 1}/${payload.data.totalInstallments})`,
              details: payload.data.details,
              amount: baseAmount + (index < remainder ? 1 : 0),
              type: "expense" as const,
              categoryId: payload.data.categoryId,
              creditCardId: payload.data.creditCardId,
              transactionDate: dueDate,
              dueDate,
              status: "pending" as const,
              installmentGroupId: operation.entityId,
              installmentNumber: index + 1,
              createdBy: userId,
              updatedBy: userId,
              version: 1,
            };
          });
          try {
            const group = await InstallmentGroup.create({
              _id: operation.entityId,
              workspaceId: parsed.data.workspaceId,
              description: payload.data.description,
              details: payload.data.details,
              totalAmount: payload.data.totalAmount,
              totalInstallments: payload.data.totalInstallments,
              installmentAmount: baseAmount,
              purchaseDate: new Date(payload.data.purchaseDate),
              firstDueDate,
              categoryId: payload.data.categoryId,
              creditCardId: payload.data.creditCardId,
              createdBy: userId,
            });
            await Transaction.insertMany(transactions);
            await AuditLog.create({
              workspaceId: parsed.data.workspaceId,
              userId,
              entity: operation.entity,
              entityId: operation.entityId,
              action: "create",
              newData: group.toObject(),
            });
            result = "success";
            message = "Parcelamento sincronizado";
          } catch (error) {
            await Promise.all([
              InstallmentGroup.deleteOne({ _id: operation.entityId }),
              Transaction.deleteMany({ installmentGroupId: operation.entityId }),
            ]);
            throw error;
          }
        }
      } else if (operation.entity === "transaction" && operation.operation === "create") {
        const payload = transactionCreateSchema.safeParse(operation.payload);
        if (!payload.success) {
          message = "Dados do lançamento inválidos";
        } else if ([payload.data.transactionDate, payload.data.dueDate, payload.data.paidAt].some((date) => date !== undefined && Number.isNaN(Date.parse(date)))) {
          message = "Uma ou mais datas informadas são inválidas";
        } else if (await Transaction.exists({ _id: operation.entityId, workspaceId: parsed.data.workspaceId })) {
          result = "conflict";
          message = "O lançamento já existe no servidor";
        } else {
          if (payload.data.categoryId) {
            const category = await Category.findOne({ _id: payload.data.categoryId, workspaceId: parsed.data.workspaceId, type: payload.data.type }).lean();
            if (!category) {
              message = "Categoria inválida para este workspace";
              await SyncOperation.create({ _id: operation.id, workspaceId: parsed.data.workspaceId, userId, operation: operation.operation, entity: operation.entity, entityId: operation.entityId, result });
              results.push({ id: operation.id, result, message });
              continue;
            }
          }
          if (payload.data.creditCardId && payload.data.type !== "expense") {
            message = "Cartão de crédito só pode ser vinculado a despesas";
            await SyncOperation.create({ _id: operation.id, workspaceId: parsed.data.workspaceId, userId, operation: operation.operation, entity: operation.entity, entityId: operation.entityId, result });
            results.push({ id: operation.id, result, message });
            continue;
          }
          if (payload.data.creditCardId && payload.data.status === "paid") {
            message = "Despesas no cartão são pagas ao quitar a fatura, não individualmente";
            await SyncOperation.create({ _id: operation.id, workspaceId: parsed.data.workspaceId, userId, operation: operation.operation, entity: operation.entity, entityId: operation.entityId, result });
            results.push({ id: operation.id, result, message });
            continue;
          }
          if (payload.data.creditCardId && !(await CreditCard.exists({ _id: payload.data.creditCardId, workspaceId: parsed.data.workspaceId, active: true }))) {
            message = "Cartão de crédito inválido para este workspace";
            await SyncOperation.create({ _id: operation.id, workspaceId: parsed.data.workspaceId, userId, operation: operation.operation, entity: operation.entity, entityId: operation.entityId, result });
            results.push({ id: operation.id, result, message });
            continue;
          }
          const transaction = await Transaction.create({
            ...payload.data,
            status: payload.data.creditCardId ? "pending" : payload.data.status,
            paidAt: payload.data.creditCardId ? undefined : payload.data.paidAt ? new Date(payload.data.paidAt) : undefined,
            _id: operation.entityId,
            workspaceId: parsed.data.workspaceId,
            transactionDate: new Date(payload.data.transactionDate),
            dueDate: payload.data.dueDate ? new Date(payload.data.dueDate) : undefined,
            createdBy: userId,
            updatedBy: userId,
            version: 1,
          });
          await AuditLog.create({ workspaceId: parsed.data.workspaceId, userId, entity: operation.entity, entityId: operation.entityId, action: "create", newData: transaction.toObject() });
          result = "success";
          message = "Lançamento sincronizado";
        }
      } else if (operation.entity === "transaction" && operation.operation === "update") {
        const current = await Transaction.findOne({ _id: operation.entityId, workspaceId: parsed.data.workspaceId, deletedAt: { $exists: false } });
        const payload = transactionUpdateSchema.safeParse(operation.payload);
        if (!payload.success) {
          message = "Dados do lançamento inválidos";
        } else if (!current) {
          message = "Lançamento não encontrado";
        } else if (operation.baseVersion !== current.version) {
          result = "conflict";
          message = "O lançamento foi alterado no servidor";
          server = current.toObject();
        } else if ([payload.data.transactionDate, payload.data.dueDate, payload.data.paidAt].some((date) => date !== undefined && Number.isNaN(Date.parse(date)))) {
          message = "Uma ou mais datas informadas são inválidas";
        } else if (payload.data.creditCardId && (payload.data.type ?? current.type) !== "expense") {
          message = "Cartão de crédito só pode ser vinculado a despesas";
        } else if (payload.data.creditCardId && !(await CreditCard.exists({ _id: payload.data.creditCardId, workspaceId: parsed.data.workspaceId, active: true }))) {
          message = "Cartão de crédito inválido para este workspace";
        } else if (
          (payload.data.creditCardId ?? (payload.data.creditCardId === null ? undefined : current.creditCardId?.toString())) &&
          payload.data.status === "paid"
        ) {
          message = "Despesas no cartão são pagas ao quitar a fatura, não individualmente";
        } else if ((payload.data.categoryId === null ? undefined : payload.data.categoryId ?? current.categoryId) && !(await Category.exists({ _id: payload.data.categoryId ?? current.categoryId, workspaceId: parsed.data.workspaceId, type: payload.data.type ?? current.type }))) {
          message = "Categoria inválida para este workspace";
        } else {
          const previous = current.toObject();
          const update: { $set: Record<string, unknown>; $unset?: Record<string, 1>; $inc: { version: number } } = {
            $set: { ...payload.data, updatedBy: userId },
            $inc: { version: 1 },
          };
          if (payload.data.categoryId === null) {
            delete update.$set.categoryId;
            update.$unset = { categoryId: 1 };
          }
          if (payload.data.creditCardId === null) {
            delete update.$set.creditCardId;
            update.$unset = { ...update.$unset, creditCardId: 1 };
          }
          if (payload.data.status === "pending" && payload.data.paidAt === undefined) {
            delete update.$set.paidAt;
            update.$unset = { ...update.$unset, paidAt: 1 };
          }
          const updated = await Transaction.findOneAndUpdate(
            { _id: operation.entityId, workspaceId: parsed.data.workspaceId, version: current.version },
            update,
            { new: true, runValidators: true },
          );
          if (!updated) {
            result = "conflict";
            message = "O lançamento foi alterado no servidor";
            server = await Transaction.findById(operation.entityId).lean();
          } else {
            await AuditLog.create({ workspaceId: parsed.data.workspaceId, userId, entity: operation.entity, entityId: operation.entityId, action: "update", previousData: previous, newData: updated.toObject() });
            result = "success";
            message = "Lançamento sincronizado";
          }
        }
      } else if (operation.entity === "transaction" && operation.operation === "delete") {
        const current = await Transaction.findOne({ _id: operation.entityId, workspaceId: parsed.data.workspaceId });
        if (!current) {
          result = "success";
          message = "Lançamento já removido";
        } else if (current.deletedAt) {
          result = "success";
          message = "Lançamento já está na lixeira";
        } else if (operation.baseVersion !== current.version) {
          result = "conflict";
          message = "O lançamento foi alterado no servidor";
          server = current.toObject();
        } else {
          const deleted = await Transaction.findOneAndUpdate(
            { _id: operation.entityId, workspaceId: parsed.data.workspaceId, version: current.version, deletedAt: { $exists: false } },
            { $set: { deletedAt: new Date(), deletedBy: userId, updatedBy: userId }, $inc: { version: 1 } },
            { new: true },
          );
          if (!deleted) {
            result = "conflict";
            message = "O lançamento foi alterado no servidor";
            server = await Transaction.findById(operation.entityId).lean();
          } else {
            await AuditLog.create({ workspaceId: parsed.data.workspaceId, userId, entity: operation.entity, entityId: operation.entityId, action: "delete", previousData: deleted.toObject() });
            result = "success";
            message = "Lançamento movido para a lixeira";
          }
        }
      }

      await SyncOperation.create({
        _id: operation.id,
        workspaceId: parsed.data.workspaceId,
        userId,
        operation: operation.operation,
        entity: operation.entity,
        entityId: operation.entityId,
        result,
      });
      results.push({ id: operation.id, result, message, ...(server ? { server } : {}) });
    } catch (error) {
      console.error(`Falha ao processar operação de sincronização ${operation.id}:`, error);
      results.push({ id: operation.id, result: "error", message: "Falha temporária ao processar a operação" });
    }
  }
  return NextResponse.json({ results });
}
