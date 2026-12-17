import mongoose from "mongoose";
const { Schema } = mongoose;

const subscriptionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    packageId: { type: Schema.Types.ObjectId, ref: "Package", required: true },
    orderId: { type: Schema.Types.ObjectId, ref: "Order" },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    status: { type: String, enum: ["active", "expired", "cancelled"], default: "active" },
  },
  { timestamps: true, collection: "subscriptions" }
);
subscriptionSchema.index({ userId: 1, endAt: -1 });
subscriptionSchema.index({ orderId: 1 }, { unique: true, sparse: true });

export default mongoose.model("Subscription", subscriptionSchema);