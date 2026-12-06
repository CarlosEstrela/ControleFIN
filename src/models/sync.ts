import mongoose from "mongoose";

const operationSchema = new mongoose.Schema({
  _id: { type: String, required: true }, workspaceId: { type: mongoose.Schema.Types.ObjectId, required: true }, userId: { type: mongoose.Schema.Types.ObjectId, required: true },
  operation: { type: String, enum: ["create", "update", "delete"], required: true }, entity: { type: String, required: true }, entityId: { type: String, required: true },
  processedAt: { type: Date, default: Date.now }, result: { type: String, enum: ["success", "conflict", "rejected"], required: true },
});
const auditSchema = new mongoose.Schema({ workspaceId: mongoose.Schema.Types.ObjectId, userId: mongoose.Schema.Types.ObjectId, entity: String, entityId: String, action: { type: String, enum: ["create", "update", "delete"] }, previousData: mongoose.Schema.Types.Mixed, newData: mongoose.Schema.Types.Mixed }, { timestamps: true });

export const SyncOperation = mongoose.models.SyncOperation ?? mongoose.model("SyncOperation", operationSchema);
export const AuditLog = mongoose.models.AuditLog ?? mongoose.model("AuditLog", auditSchema);
