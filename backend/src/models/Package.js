import mongoose from "mongoose";
import { money, jsonOptions } from "./_helpers.js";
const { Schema } = mongoose;

const packageSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    price: money,
    durationDays: { type: Number, required: true, min: 1 },
    includesPremium: { type: Boolean, default: false },
    backIssueDays: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, collection: "packages", ...jsonOptions }
);

export default mongoose.model("Package", packageSchema);