import mongoose from "mongoose";
const { Schema } = mongoose;

const auditLogSchema = new Schema(
  {
    actor: {
      type: { type: String, enum: ["system", "user"], required: true },
      id: { type: String, required: true },
    },
    action: { type: String, required: true },
    targetType: { type: String, required: true },
    targetId: { type: String, required: true },
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },
    at: { type: Date, default: Date.now },
  },
  { collection: "auditLogs" }
);
auditLogSchema.index({ targetType: 1, targetId: 1, at: -1 });
auditLogSchema.index({ "actor.id": 1, at: -1 });

export default mongoose.model("AuditLog", auditLogSchema);