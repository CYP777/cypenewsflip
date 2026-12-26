import mongoose from "mongoose";
const { Schema } = mongoose;

// หมวดหมู่ของเอกสาร เพิ่มจากหน้า /admin/categories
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
