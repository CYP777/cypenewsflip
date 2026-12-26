import mongoose from "mongoose";
const { Schema } = mongoose;

const images = new Schema({ read: String, zoom: String, thumb: String }, { _id: false });

const page = new Schema(
  // sourceNo: ลำดับหน้าในไฟล์ต้นฉบับ (ไม่มี = เท่ากับ pageNo) ใช้อ้างถึงหน้าเดิมหลังจัดเรียงใหม่
  { pageNo: { type: Number, required: true }, sourceNo: Number, width: Number, height: Number, images },
  { _id: false }
);

const sourceFileFields = {
  driveFileId: String,
  uploadId: Schema.Types.ObjectId, // มาจากการอัปโหลดในหน้า Admin (แทน driveFileId)
  name: String,
  md5: String,
  size: Number,
  modifiedTime: Date,
};

const issueSchema = new Schema(
  {
    // วันที่ของเอกสาร ใช้เรียงและแบ่งตามเดือน (อัปโหลดจากหน้า Admin = วันที่อัปโหลด)
    issueDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    // หนังสือพิมพ์รายวันจาก Google Drive: วันละฉบับ (ไฟล์ใหม่ของวันเดิมแทนที่ฉบับเดิม)
    daily: { type: Boolean, default: false },
    // URL ของเอกสารอื่น ๆ: /issues/<code> เช่น magazine-0001 (worker เป็นผู้ตั้ง)
    code: String,
    issueNo: String,
    issueTitle: String,
    category: String,
    status: { type: String, enum: ["ready", "unpublished"], default: "ready" },
    publishAt: { type: Date, required: true },
    pageCount: Number,
    version: { type: Number, default: 1 },
    storagePrefix: String,
    // คีย์เข้ารหัสภาพหน้าของเวอร์ชันนี้ ห้ามส่งออกทาง API (ไม่มี = ฉบับเก่าที่ไม่ได้เข้ารหัส) ดู pageCrypto.js
    encKey: String,
    cover: { large: String, thumb: String },
    pages: [page],
    sourceFile: new Schema(sourceFileFields, { _id: false }),
    files: [
      new Schema(
        { ...sourceFileFields, version: Number, storagePrefix: String, encKey: String, processedAt: Date },
        { _id: false }
      ),
    ],
    settingsOverride: { type: Schema.Types.Mixed, default: undefined }, // ค่า Flipbook เฉพาะฉบับ
    // เหมือน Upload.editor สำหรับฉบับจาก Drive ซึ่งไม่มีงานอัปโหลดให้เก็บ
    editor: { type: Schema.Types.Mixed, default: undefined },
    passwordHash: { type: String, default: null }, // รหัสผ่านสำหรับอ่าน (null = สาธารณะ) ห้ามส่งออกทาง API ดู issuePassword.js
    lastError: { type: String, default: null },
  },
  { timestamps: true, collection: "issues" }
);
issueSchema.index({ status: 1, publishAt: -1 });
issueSchema.index({ issueDate: -1 });
issueSchema.index({ code: 1 }, { name: "code", unique: true, partialFilterExpression: { code: { $exists: true } } });
issueSchema.index({ issueDate: 1 }, { name: "daily_issueDate", unique: true, partialFilterExpression: { daily: true } });

export default mongoose.model("Issue", issueSchema);