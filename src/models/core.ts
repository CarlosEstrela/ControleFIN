import mongoose, { InferSchemaType, Model } from "mongoose";

const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true, lowercase: true },
  passwordHash: { type: String, required: true },
}, { timestamps: true });

const workspaceSchema = new mongoose.Schema({
  name: { type: String, required: true },
  description: String,
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  currency: { type: String, default: "BRL" },
  timezone: { type: String, default: "America/Sao_Paulo" },
}, { timestamps: true });

const memberSchema = new mongoose.Schema({
  workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "Workspace", required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  role: { type: String, enum: ["admin", "editor", "viewer"], required: true },
  status: { type: String, enum: ["active", "invited", "removed"], default: "active" },
  invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  joinedAt: Date,
}, { timestamps: true });
memberSchema.index({ workspaceId: 1, userId: 1 }, { unique: true });

const invitationSchema = new mongoose.Schema({
  workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "Workspace", required: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  role: { type: String, enum: ["editor", "viewer"], required: true },
  tokenHash: { type: String, required: true, unique: true },
  invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  expiresAt: { type: Date, required: true },
  acceptedAt: Date,
}, { timestamps: true });
invitationSchema.index({ workspaceId: 1, email: 1, acceptedAt: 1 });

export type UserDocument = InferSchemaType<typeof userSchema>;
export type WorkspaceDocument = InferSchemaType<typeof workspaceSchema>;
export type MemberDocument = InferSchemaType<typeof memberSchema>;

export const User = (mongoose.models.User as Model<UserDocument>) ?? mongoose.model<UserDocument>("User", userSchema);
export const Workspace = (mongoose.models.Workspace as Model<WorkspaceDocument>) ?? mongoose.model<WorkspaceDocument>("Workspace", workspaceSchema);
export const WorkspaceMember = (mongoose.models.WorkspaceMember as Model<MemberDocument>) ?? mongoose.model<MemberDocument>("WorkspaceMember", memberSchema);
export const WorkspaceInvitation = mongoose.models.WorkspaceInvitation ?? mongoose.model("WorkspaceInvitation", invitationSchema);
