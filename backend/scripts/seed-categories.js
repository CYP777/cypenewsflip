// เพิ่มหมวดหมู่เริ่มต้นลงฐานข้อมูล (ครั้งเดียวต่อฐานข้อมูล): npm run seed:categories
// หลังจากนั้นเป็นหมวดหมู่ธรรมดา ลบได้ที่ /admin/categories รันซ้ำจะเพิ่มเฉพาะหมวดที่ไม่มี
import mongoose from "mongoose";
import { connectDB } from "../src/db.js";
import { Category } from "../src/models/index.js";

const DEFAULTS = [
  { name: "หนังสือพิมพ์รายวัน", code: "newspaper" },
  { name: "นิตยสาร", code: "magazine" },
  { name: "ฉบับพิเศษ", code: "special" },
];

await connectDB();
try {
  await Category.init(); // รอ unique index ก่อนเขียน
  for (const { name, code } of DEFAULTS) {
    if (await Category.exists({ $or: [{ name }, { code }] })) {
      console.log(`skip ${name} (${code}): name or code already exists`);
      continue;
    }
    await Category.create({ name, code, createdBy: "seed" });
    console.log(`added ${name} (${code})`);
  }
} finally {
  await mongoose.disconnect();
}
