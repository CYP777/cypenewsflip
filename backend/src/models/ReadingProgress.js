import mongoose from "mongoose";
const { Schema } = mongoose;

const readingProgressSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    issueId: { type: Schema.Types.ObjectId, ref: "Issue", required: true },
    lastPage: { type: Number, default: 1, min: 1 },
    mode: { type: String, enum: ["classic", "interactive"], default: "classic" },
  },
  { timestamps: true, collection: "readingProgress" }
);
readingProgressSchema.index({ userId: 1, issueId: 1 }, { unique: true });

export default mongoose.model("ReadingProgress", readingProgressSchema);