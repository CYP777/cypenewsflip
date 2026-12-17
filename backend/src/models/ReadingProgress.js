import mongoose from "mongoose";
const { Schema } = mongoose;

const readingProgressSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    issueDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    lastPage: { type: Number, default: 1, min: 1 },
    mode: { type: String, enum: ["classic", "interactive"], default: "classic" },
  },
  { timestamps: true, collection: "readingProgress" }
);
readingProgressSchema.index({ userId: 1, issueDate: 1 }, { unique: true });

export default mongoose.model("ReadingProgress", readingProgressSchema);