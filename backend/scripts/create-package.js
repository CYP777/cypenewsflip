// สร้างหรือแก้แพ็กเกจสมาชิก (ก่อนมีหน้าจัดการแพ็กเกจใน Admin ตาม P2.2)
//   npm run package:create -- "<ชื่อ>" <ราคาบาท> <จำนวนวัน>
//   เช่น npm run package:create -- "รายเดือน" 99 30
// ชื่อซ้ำ = แก้ราคา/จำนวนวันของแพ็กเกจเดิม
import mongoose from "mongoose";
import { connectDB } from "../src/db.js";
import { Package } from "../src/models/index.js";

const [name, price, days] = process.argv.slice(2);
const durationDays = Number(days);
if (!name || !/^\d+(\.\d{1,2})?$/.test(price ?? "") || !Number.isInteger(durationDays) || durationDays < 1) {
  console.error('usage: npm run package:create -- "<name>" <price> <days>');
  process.exit(1);
}

await connectDB();
try {
  const pkg = await Package.findOneAndUpdate(
    { name },
    { $set: { price, durationDays, isActive: true } },
    { upsert: true, returnDocument: "after", runValidators: true }
  );
  console.log(`package ${pkg._id}: ${pkg.name} ${pkg.price} THB / ${pkg.durationDays} days`);
} finally {
  await mongoose.disconnect();
}
