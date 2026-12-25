import mongoose from "mongoose";
const { Schema } = mongoose;

// โฟลเดอร์จัดไฟล์ของแต่ละคน (ชั้นเดียว ไม่ซ้อนกัน) ไฟล์ที่ตัวเองอัปโหลดอ้างถึงด้วย Upload.folderId
// ไฟล์จาก Drive และของคนอื่นเก็บที่ issueIds แทน แต่ละคนจึงจัดเข้าโฟลเดอร์ตัวเองได้โดยไม่กระทบคนอื่น
const folderSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    createdBy: { type: String, required: true },
    issueIds: { type: [Schema.Types.ObjectId], default: [] },
  },
  { timestamps: true, collection: "folders" }
);
folderSchema.index({ createdBy: 1, name: 1 }, { unique: true });

export default mongoose.model("Folder", folderSchema);
