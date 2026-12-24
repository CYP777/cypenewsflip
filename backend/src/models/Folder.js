import mongoose from "mongoose";
const { Schema } = mongoose;

// โฟลเดอร์จัดงานอัปโหลดของแต่ละคน (ชั้นเดียว ไม่ซ้อนกัน) ไฟล์อ้างถึงด้วย Upload.folderId
const folderSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    createdBy: { type: String, required: true },
  },
  { timestamps: true, collection: "folders" }
);
folderSchema.index({ createdBy: 1, name: 1 }, { unique: true });

export default mongoose.model("Folder", folderSchema);
