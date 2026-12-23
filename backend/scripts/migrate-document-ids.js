// ย้ายข้อมูลเดิม (หนึ่งฉบับต่อวัน คีย์ด้วย issueDate) มาเป็นเอกสารที่มี id ของตัวเอง
//   npm run migrate:document-ids
// รันซ้ำได้ ต้องรันก่อน deploy backend/worker เวอร์ชันนี้
//   1) ฉบับเดิมทั้งหมดเป็นหนังสือพิมพ์รายวัน: daily = true, หมวดหมู่ "หนังสือพิมพ์รายวัน"
//   2) งานอัปโหลดเดิมผูกกับฉบับด้วย issueId
//   3) ลบ unique index เดิมของ issueDate (ใช้ index daily_issueDate แทน)
import mongoose from "mongoose";

const DAILY_CATEGORY = "หนังสือพิมพ์รายวัน";

await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.MONGODB_DB || undefined });
const db = mongoose.connection.db;
const issues = db.collection("issues");
const uploads = db.collection("uploads");

try {
  // ต้องลบ index เดิมก่อน ไม่อย่างนั้นสร้าง index ใหม่ที่ key เดียวกันไม่ได้
  const indexes = await issues.indexes();
  if (indexes.some((i) => i.name === "issueDate_1")) {
    await issues.dropIndex("issueDate_1");
    console.log("dropped index issues.issueDate_1");
  }
  const uploadIndexes = await uploads.indexes().catch(() => []);
  if (uploadIndexes.some((i) => i.name === "status_1_issueDate_1")) {
    await uploads.dropIndex("status_1_issueDate_1");
    console.log("dropped index uploads.status_1_issueDate_1");
  }

  const daily = await issues.updateMany({ daily: { $exists: false } }, { $set: { daily: true } });
  const category = await issues.updateMany(
    { daily: true, category: { $exists: false } },
    { $set: { category: DAILY_CATEGORY } }
  );
  console.log(`issues: daily ${daily.modifiedCount}, category ${category.modifiedCount}`);

  let linked = 0;
  const orphans = [];
  for await (const u of uploads.find({ issueId: { $exists: false } }, { projection: { issueDate: 1 } })) {
    // ฉบับที่สร้างจากงานนี้ ถ้าไม่เจอใช้หนังสือพิมพ์รายวันของวันเดียวกัน (งานที่ล้มเหลว/ยังไม่ได้ทำ)
    const issue =
      (await issues.findOne({ $or: [{ "sourceFile.uploadId": u._id }, { "files.uploadId": u._id }] }, { projection: { _id: 1 } })) ??
      (await issues.findOne({ issueDate: u.issueDate, daily: true }, { projection: { _id: 1 } }));
    const issueId = issue?._id ?? new mongoose.Types.ObjectId();
    if (!issue) orphans.push(String(u._id));
    await uploads.updateOne(
      { _id: u._id },
      { $set: { issueId, ...(issue ? {} : { category: DAILY_CATEGORY }) } }
    );
    linked++;
  }
  console.log(`uploads linked: ${linked}${orphans.length ? ` (new id for ${orphans.join(", ")})` : ""}`);

  await issues.createIndex(
    { issueDate: 1 },
    { name: "daily_issueDate", unique: true, partialFilterExpression: { daily: true } }
  );
  await issues.createIndex({ issueDate: -1 });
  await uploads.createIndex({ status: 1, issueId: 1 });
  console.log("done");
} finally {
  await mongoose.disconnect();
}
