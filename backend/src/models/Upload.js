import mongoose from "mongoose";
const { Schema } = mongoose;

// ไฟล์ที่ Admin อัปโหลดจากหน้าเว็บเพื่อสร้าง/แทนที่ฉบับ (worker รวมตามลำดับใน files แล้วแปลงเป็นภาพ)
// uploading -> queued (ไฟล์ขึ้น R2 ครบ) -> processing -> done | failed
const uploadSchema = new Schema(
  {
    issueDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    issueTitle: { type: String, trim: true, maxlength: 200 },
    publishAt: { type: Date, required: true },
    files: [
      new Schema(
        { key: { type: String, required: true }, name: String, size: Number, type: { type: String } },
        { _id: false }
      ),
    ],
    status: {
      type: String,
      enum: ["uploading", "queued", "processing", "done", "failed"],
      default: "uploading",
    },
    error: { type: String, default: null },
    version: Number, // เวอร์ชันของฉบับที่ได้เมื่อเสร็จ
    pageCount: Number,
    createdBy: { type: String, required: true },
    submittedAt: Date,
    startedAt: Date,
    finishedAt: Date,
  },
  { timestamps: true, collection: "uploads" }
);
uploadSchema.index({ status: 1, issueDate: 1 });
uploadSchema.index({ createdAt: -1 });

export default mongoose.model("Upload", uploadSchema);
