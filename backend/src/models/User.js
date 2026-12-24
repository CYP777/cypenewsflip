import mongoose from "mongoose";
const { Schema } = mongoose;

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
    passwordHash: { type: String, select: false },
    // sub จาก OAuth ขององค์กร (ใช้ระบุตัวผู้ใช้ เพราะอีเมลเปลี่ยนได้)
    oauthSub: { type: String, unique: true, sparse: true },
    userName: { type: String, unique: true },
    firstName: { type: String, trim: true },
    lastName: { type: String, trim: true },
    avatarKey: { type: String }, // key ของรูปโปรไฟล์ใน R2
    role: { type: String, enum: ["reader", "editor", "admin"], default: "reader" },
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