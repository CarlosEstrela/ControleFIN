import mongoose, { InferSchemaType, Model } from "mongoose";

const categorySchema = new mongoose.Schema({ workspaceId: mongoose.Schema.Types.ObjectId, name: { type: String, required: true }, type: { type: String, enum: ["income", "expense", "investment"] }, subcategories: [{ name: String }], }, { timestamps: true });
categorySchema.index({ workspaceId: 1, name: 1, type: 1 }, { unique: true });
const creditCardSchema = new mongoose.Schema({
  workspaceId: { type: mongoose.Schema.Types.ObjectId, required: true },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  limit: { type: Number, required: true, min: 0 },
  closingDay: { type: Number, required: true, min: 1, max: 31 },
  dueDay: { type: Number, required: true, min: 1, max: 31 },
  active: { type: Boolean, default: true },
}, { timestamps: true });
creditCardSchema.index({ workspaceId: 1, name: 1 }, { unique: true });
const transactionSchema = new mongoose.Schema({
  _id: { type: String, required: true }, workspaceId: { type: mongoose.Schema.Types.ObjectId, required: true },
  description: { type: String, required: true }, details: { type: String, maxlength: 2000 }, amount: { type: Number, required: true, min: 0 },
  type: { type: String, enum: ["income", "expense", "investment"], required: true },
  categoryId: mongoose.Schema.Types.ObjectId, subcategoryId: String, paymentMethodId: mongoose.Schema.Types.ObjectId, creditCardId: { type: mongoose.Schema.Types.ObjectId, ref: "CreditCard" },
  transactionDate: { type: Date, required: true }, dueDate: Date, paidAt: Date,
  status: { type: String, enum: ["paid", "pending", "cancelled"], default: "pending" },
  deletedAt: Date, deletedBy: mongoose.Schema.Types.ObjectId,
  installmentGroupId: String, installmentNumber: Number, recurringGroupId: String, recurringNumber: Number, createdBy: mongoose.Schema.Types.ObjectId, updatedBy: mongoose.Schema.Types.ObjectId,
  version: { type: Number, default: 1 },
}, { timestamps: true });
transactionSchema.index({ workspaceId: 1, transactionDate: -1 });
transactionSchema.index({ workspaceId: 1, creditCardId: 1, transactionDate: 1 });

const installmentSchema = new mongoose.Schema({
  _id: { type: String, required: true }, workspaceId: { type: mongoose.Schema.Types.ObjectId, required: true },
  description: { type: String, required: true }, details: { type: String, maxlength: 2000 }, totalAmount: { type: Number, required: true }, totalInstallments: { type: Number, required: true }, installmentAmount: { type: Number, required: true },
  purchaseDate: { type: Date, required: true }, firstDueDate: { type: Date, required: true },   categoryId: mongoose.Schema.Types.ObjectId, subcategoryId: String, paymentMethodId: mongoose.Schema.Types.ObjectId, creditCardId: { type: mongoose.Schema.Types.ObjectId, ref: "CreditCard" },
  createdBy: mongoose.Schema.Types.ObjectId,
}, { timestamps: true });

const recurringSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  workspaceId: { type: mongoose.Schema.Types.ObjectId, required: true },
  description: { type: String, required: true },
  details: { type: String, maxlength: 2000 },
  amount: { type: Number, required: true },
  type: { type: String, enum: ["income", "expense", "investment"], required: true },
  categoryId: mongoose.Schema.Types.ObjectId,
  creditCardId: { type: mongoose.Schema.Types.ObjectId, ref: "CreditCard" },
  frequency: { type: String, enum: ["weekly", "monthly", "yearly"], required: true },
  startDate: { type: Date, required: true },
  occurrenceCount: { type: Number, required: true },
  createdBy: mongoose.Schema.Types.ObjectId,
}, { timestamps: true });

const balanceSchema = new mongoose.Schema({ workspaceId: { type: mongoose.Schema.Types.ObjectId, required: true }, year: Number, month: Number, openingBalance: { type: Number, default: 0 }, mode: { type: String, enum: ["automatic", "manual"], default: "automatic" }, manualAdjustment: { type: Number, default: 0 }, version: { type: Number, default: 1 }, updatedBy: mongoose.Schema.Types.ObjectId }, { timestamps: true });
balanceSchema.index({ workspaceId: 1, year: 1, month: 1 }, { unique: true });

const budgetSchema = new mongoose.Schema({ workspaceId: mongoose.Schema.Types.ObjectId, year: Number, month: Number, categoryId: mongoose.Schema.Types.ObjectId, subcategoryId: String, plannedAmount: Number, spendingLimit: Number }, { timestamps: true });
budgetSchema.index({ workspaceId: 1, year: 1, month: 1, categoryId: 1 }, { unique: true });
const cardInvoiceSchema = new mongoose.Schema({
  workspaceId: { type: mongoose.Schema.Types.ObjectId, required: true },
  cardId: { type: mongoose.Schema.Types.ObjectId, ref: "CreditCard", required: true },
  periodStart: { type: Date, required: true },
  periodEnd: { type: Date, required: true },
  dueDate: { type: Date, required: true },
  status: { type: String, enum: ["pending", "paid"], default: "pending" },
  paidAt: Date,
}, { timestamps: true });
cardInvoiceSchema.index({ cardId: 1, periodEnd: 1 }, { unique: true });

export type TransactionDocument = InferSchemaType<typeof transactionSchema>;
export type InstallmentDocument = InferSchemaType<typeof installmentSchema>;
export const Category = mongoose.models.Category ?? mongoose.model("Category", categorySchema);
export const CreditCard = mongoose.models.CreditCard ?? mongoose.model("CreditCard", creditCardSchema);
export const CardInvoice = mongoose.models.CardInvoice ?? mongoose.model("CardInvoice", cardInvoiceSchema);
export const Transaction = (mongoose.models.Transaction as Model<TransactionDocument>) ?? mongoose.model<TransactionDocument>("Transaction", transactionSchema);
export const InstallmentGroup = (mongoose.models.InstallmentGroup as Model<InstallmentDocument>) ?? mongoose.model<InstallmentDocument>("InstallmentGroup", installmentSchema);
export const RecurringGroup = mongoose.models.RecurringGroup ?? mongoose.model("RecurringGroup", recurringSchema);
export const MonthlyBalance = mongoose.models.MonthlyBalance ?? mongoose.model("MonthlyBalance", balanceSchema);
export const Budget = mongoose.models.Budget ?? mongoose.model("Budget", budgetSchema);
