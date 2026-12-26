import mongoose from "mongoose";
const { Schema } = mongoose;

// ไฟล์ที่ Admin อัปโหลดจากหน้าเว็บเพื่อสร้าง/แทนที่ฉบับ (worker รวมตามลำดับใน files แล้วแปลงเป็นภาพ)
// queued (กดรวมไฟล์แล้ว ไฟล์อยู่ใน R2 ครบ) -> processing -> done | failed
const uploadSchema = new Schema(
  {
    issueId: { type: Schema.Types.ObjectId, required: true }, // เอกสารที่งานนี้สร้าง/ประมวลผลใหม่
    issueDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    issueTitle: { type: String, trim: true, maxlength: 200 },
    category: { type: String, trim: true, maxlength: 100 },
    publishAt: { type: Date, required: true },
    settingsOverride: { type: Schema.Types.Mixed, default: undefined }, // worker คัดลอกไปที่ Issue.settingsOverride
    // ค่าอื่นจากหน้าสร้าง/แก้ไข (คำอธิบาย คำหลัก เครื่องมือค้นหา) เก็บไว้ให้แก้ต่อ หน้าอ่านยังไม่ใช้
    editor: { type: Schema.Types.Mixed, default: undefined },
    passwordHash: { type: String, default: null }, // worker คัดลอกไปที่ Issue.passwordHash (null = สาธารณะ)
    files: [
      new Schema(
        { key: { type: String, required: true }, name: String, size: Number, type: { type: String } },
        { _id: false }
      ),
    ],
    // ลำดับหน้าที่จัดเอง: sourceNo ของแต่ละหน้าตามลำดับใหม่ (ไม่มี = ตามไฟล์) worker ใช้ตอนประมวลผลใหม่
    pageOrder: { type: [Number], default: undefined },
    status: {
      type: String,
      enum: ["queued", "processing", "done", "failed"],
      default: "queued",
    },
    error: { type: String, default: null },
    version: Number, // เวอร์ชันของฉบับที่ได้เมื่อเสร็จ
    pageCount: Number,
    createdBy: { type: String, required: true },
    submittedAt: Date,
    startedAt: Date,
    finishedAt: Date,
    folderId: { type: Schema.Types.ObjectId, ref: "Folder", default: null }, // null = อยู่นอกโฟลเดอร์
    deletedAt: { type: Date, default: null }, // ไม่ใช่ null = อยู่ในถังขยะ
  },
  { timestamps: true, collection: "uploads" }
);
uploadSchema.index({ status: 1, issueId: 1 });
uploadSchema.index({ createdAt: -1 });
uploadSchema.index({ createdBy: 1, createdAt: -1 });

export default mongoose.model("Upload", uploadSchema);
