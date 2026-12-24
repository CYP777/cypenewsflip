import mongoose from "mongoose";
const { Schema } = mongoose;

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
    passwordHash: { type: String, select: false },
    // sub จาก OAuth ขององค์กร (ใช้ระบุตัวผู้ใช้ เพราะอีเมลเปลี่ยนได้)
    oauthSub: { type: String, unique: true, sparse: true },
    // sparse: ผู้ใช้ใหม่จาก OAuth ยังไม่มีชื่อผู้ใช้ จึงมีได้หลายคนที่ไม่มีค่านี้ (ห้ามเก็บเป็น null)
    userName: { type: String, unique: true, sparse: true },
    firstName: { type: String, trim: true },
    lastName: { type: String, trim: true },
    avatarKey: { type: String }, // key ของรูปโปรไฟล์ใน R2
    // ไม่มีค่า = เพิ่งเข้าสู่ระบบครั้งแรก รอ admin กำหนดบทบาท (เข้า API ของ Admin ไม่ได้)
    // ผู้อ่านอยู่ที่เว็บแม่ ไม่มีบัญชีในระบบนี้
    role: { type: String, enum: ["editor", "admin"] },
    status: { type: String, enum: ["active", "suspended", "deleted"], default: "active" },
  },
  { timestamps: true, collection: "users" }
);

userSchema.set("toJSON", {
  versionKey: false,
  transform: (_doc, ret) => {
    delete ret.passwordHash;
    return ret;
  },
});

export default mongoose.model("User", userSchema);