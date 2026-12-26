import mongoose from "mongoose";
const { Schema } = mongoose;

// หมวดหมู่ที่เพิ่มเองจากหน้าตั้งค่า (หมวดหมู่ของระบบอยู่ใน routes/categories.js)
// code = ส่วนหน้าของ URL เอกสาร เช่น magazine-0001 worker อ่านไปใช้ตอนสร้างเอกสาร
const categorySchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true, maxlength: 100 },
    code: { type: String, required: true, unique: true, match: /^[a-z]{2,20}$/ },
    createdBy: { type: String, required: true },
  },
  { timestamps: true, collection: "categories" }
);

export default mongoose.model("Category", categorySchema);
