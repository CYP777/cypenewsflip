import mongoose from "mongoose";
import { money, jsonOptions } from "./_helpers.js";
const { Schema } = mongoose;

const orderSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    packageId: { type: Schema.Types.ObjectId, ref: "Package", required: true },
    amount: money,
    method: { type: String, enum: ["card", "promptpay", "mobile_banking", "truemoney"], required: true },
    status: {
      type: String,
      enum: ["pending", "paid", "failed", "expired", "refunded"],
      default: "pending",
    },
    gatewayRef: { type: String },
    paidAt: Date,
  },
  { timestamps: true, collection: "orders", ...jsonOptions }
);
orderSchema.index({ userId: 1, createdAt: -1 });
orderSchema.index({ gatewayRef: 1 }, { unique: true, sparse: true });

export default mongoose.model("Order", orderSchema);