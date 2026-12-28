// ดึงลายน้ำแบบ hidden จากภาพแคปหน้าจอ เพื่อดูว่าหลุดมาจากผู้อ่านคนไหน
//   npm run reveal:watermark -- <ภาพแคป> <slug> [เลขหน้า]
//   เช่น npm run reveal:watermark -- ~/Downloads/leak.jpg 2026-12-17 3
// ไม่ใส่เลขหน้า = หาให้เองจากทุกหน้า (ช้ากว่า) อ่านข้อมูลอย่างเดียว ไม่แก้อะไรในฐานข้อมูลหรือ R2
// ได้ไฟล์ 2 ภาพข้างภาพแคป (มีข้อมูลส่วนบุคคลของผู้อ่าน):
//   <ชื่อ>-watermark.png  ข้อความลายน้ำหนึ่งบรรทัด
//   <ชื่อ>-diff.png       ส่วนที่ต่างจากต้นฉบับทั้งภาพ ใช้ดูประกอบเมื่อบรรทัดแรกอ่านไม่ออก
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import mongoose from "mongoose";
import sharp from "sharp";
import { connectDB } from "../src/db.js";
import { Issue } from "../src/models/index.js";
import { decryptPage } from "../src/pageCrypto.js";
import { getObjectStream } from "../src/r2.js";
import { issueKey } from "../src/routes/issue.js";
import { locate, reveal } from "../src/watermark.js";

const MATCHED = 0.85; // คะแนนที่ถือว่าเป็นหน้านี้แน่
const POSSIBLE = 0.6; // หน้าอื่นของฉบับเดียวกันได้ราว 0.35–0.55 เพราะเลย์เอาต์คล้ายกัน

const [file, slug, pageArg] = process.argv.slice(2);
const key = slug && issueKey(slug);
if (!file || !key || (pageArg && !/^[1-9]\d*$/.test(pageArg))) {
  console.error("ใช้: npm run reveal:watermark -- <ภาพแคป> <slug เช่น 2026-12-17> [เลขหน้า]");
  process.exit(1);
}

const load = async (issue, objectKey) => {
  const data = Buffer.from(await (await getObjectStream(objectKey)).body.transformToByteArray());
  return issue.encKey && !objectKey.endsWith("-thumb.webp") ? decryptPage(issue.encKey, objectKey, data) : data;
};

try {
  // หมุนภาพตามข้อมูลจากกล้อง/มือถือก่อน
  const capture = await sharp(await readFile(file)).rotate().png().toBuffer();
  await connectDB();
  const issue = await Issue.findOne(key, { pages: 1, encKey: 1 }).lean();
  if (!issue) throw new Error(`ไม่พบเอกสาร ${slug}`);
  const pages = pageArg ? issue.pages.filter((p) => p.pageNo === Number(pageArg)) : issue.pages;
  if (pages.length === 0) throw new Error(`เอกสารนี้มี ${issue.pages.length} หน้า ไม่มีหน้า ${pageArg}`);

  const cache = new Map();
  let best = { score: -1 };
  for (const page of pages) {
    const found = await locate(await load(issue, page.images.read), capture, cache);
    console.log(`หน้า ${page.pageNo}: เหมือน ${Math.max(0, found.score * 100).toFixed(0)}%`);
    if (found.score > best.score) best = { ...found, page };
    if (best.score >= MATCHED) break;
  }
  if (best.score < POSSIBLE) throw new Error("ไม่พบหน้าที่ตรงกับภาพแคป ตรวจว่าเป็นฉบับนี้ และภาพไม่ได้เอียงหรือถ่ายด้วยกล้อง");

  const { read, zoom } = best.page.images;
  const result = await reveal([await load(issue, read), await load(issue, zoom)], capture, best);
  const out = path.join(path.dirname(file), path.parse(file).name);
  await writeFile(`${out}-watermark.png`, result.text);
  await writeFile(`${out}-diff.png`, result.diff);
  console.log(`\nใช้หน้า ${best.page.pageNo} · ข้อความที่ซ้ำกันตรงกัน ${Math.max(0, result.agreement * 100).toFixed(0)}%`);
  if (result.agreement < 0.04) console.log("ต่ำมาก: อาจไม่มีลายน้ำ หรือภาพเสียหายเกินไป อย่าใช้สรุปว่าเป็นใคร");
  console.log(`${out}-watermark.png\n${out}-diff.png`);
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
