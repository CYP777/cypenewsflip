import mongoose from "mongoose";
const { Schema } = mongoose;

const jobSchema = new Schema(
  {
    type: { type: String, enum: ["ingest", "upload"], required: true },
    status: { type: String, enum: ["running", "succeeded", "failed"], default: "running" },
    startedAt: { type: Date, required: true },
    finishedAt: Date,
    attempt: { type: Number, default: 0 },
    results: [],
    skipped: [],
    failures: [],
  },
  { collection: "jobs" }
);
jobSchema.index({ type: 1, startedAt: -1 });

export default mongoose.model("Job", jobSchema);