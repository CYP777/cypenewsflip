// E-Newspaper worker
//   node src/index.js          -> ingest: ดึง PDF จาก Drive แปลงเป็นภาพ อัปขึ้น R2 บันทึก Mongo
//   node src/index.js check    -> ตรวจว่าฉบับวันนี้พร้อมก่อนเวลาเผยแพร่ ถ้าไม่พร้อมแจ้ง Telegram
//   node src/index.js upload <id> -> แปลงไฟล์ที่ Admin อัปโหลดจากหน้าเว็บ (API สั่งรันทันทีหลังอัปโหลด)
import { drive as driveApi, auth as gauth } from "@googleapis/drive";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rm, open } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { ObjectId } from "mongodb";

import { getDB, closeDB, ensureIndexes } from "./db.js";
import { downloadObject, putObject } from "./r2.js";
import { encryptPage, newEncKey } from "./pageCrypto.js";
import { notify } from "./telegram.js";
import { parseThaiFileName, publishAtFor, todayInBangkok } from "./dates.js";

const run = promisify(execFile);

const DPI = Number(process.env.RENDER_DPI || 200);
const ZOOM_WIDTH = Number(process.env.ZOOM_WIDTH || 2400);
const READ_WIDTH = Number(process.env.READ_WIDTH || 1200);
const THUMB_WIDTH = Number(process.env.THUMB_WIDTH || 200);
const COVER_THUMB_WIDTH = Number(process.env.COVER_THUMB_WIDTH || 300);
const WEBP_QUALITY = Number(process.env.WEBP_QUALITY || 80);
// ปกใหญ่: หน้าแรกเรนเดอร์ละเอียดกว่าหน้าอื่น แล้วเก็บเป็นไฟล์แยก
const COVER_DPI = Number(process.env.COVER_DPI || 300);
const COVER_LARGE_WIDTH = Number(process.env.COVER_LARGE_WIDTH || 3000);
const COVER_QUALITY = Number(process.env.COVER_QUALITY || 92);
// จำนวนหน้ารวมต่อฉบับ (ทุกไฟล์รวมกัน)
const MAX_PAGES = 200;
const IMAGE_FORMATS = new Set(["jpeg", "png", "webp"]);
// งานอัปโหลดที่ค้างสถานะ processing นานกว่านี้ถือว่า worker ตายกลางทาง ให้รอบถัดไปทำใหม่
const STALE_UPLOAD_MS = 60 * 60 * 1000;
const SYSTEM_ACTOR = { type: "system", id: "ingest-job" };
// หมวดหมู่ของหนังสือพิมพ์รายวันที่ดึงจาก Google Drive
const DAILY_CATEGORY = "หนังสือพิมพ์รายวัน";
// URL ของเอกสารที่ไม่ใช่หนังสือพิมพ์รายวัน: /issues/<หมวด>-<เลขรัน> เช่น magazine-0001
// (หนังสือพิมพ์รายวันใช้ /issues/YYYY-MM-DD) หมวดหมู่ที่เพิ่มเองในหน้าตั้งค่าอ่านรหัสจาก collection categories
// ไม่มีหมวดหมู่หรือไม่พบรหัส = doc-xxxx
const CATEGORY_CODES = {
  [DAILY_CATEGORY]: "newspaper",
  "นิตยสาร": "magazine",
  "ฉบับพิเศษ": "special",
};

// เลขรันต่อหมวด เพิ่มแบบ atomic (เลขที่ใช้ไปแล้วไม่นำกลับมาใช้ แม้งานจะล้มเหลว)
async function nextIssueCode(db, category) {
  const added = category && !CATEGORY_CODES[category] && (await db.collection("categories").findOne({ name: category }));
  const prefix = CATEGORY_CODES[category] ?? (added?.code || "doc");
  const counter = await db
    .collection("counters")
    .findOneAndUpdate({ _id: `issueCode:${prefix}` }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: "after" });
  return `${prefix}-${String(counter.seq).padStart(4, "0")}`;
}
const issueLabel = (r) => r.issueTitle || r.issueDate;

let driveClient;
function drive() {
  if (!driveClient) {
    const auth = new gauth.GoogleAuth({
      scopes: ["https://www.googleapis.com/auth/drive.readonly"],
    });
    driveClient = driveApi({ version: "v3", auth });
  }
  return driveClient;
}

// ---------- Google Drive ----------

async function listDriveFiles() {
  const folderId = process.env.DRIVE_FOLDER_ID;
  if (!folderId) throw new Error("ยังไม่ได้ตั้ง DRIVE_FOLDER_ID");

  const files = [];
  let pageToken;
  do {
    const res = await drive().files.list({
      q: `'${folderId}' in parents and mimeType='application/pdf' and trashed=false`,
      fields: "nextPageToken, files(id, name, md5Checksum, modifiedTime, size)",
      pageSize: 100,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    files.push(...(res.data.files || []));
    pageToken = res.data.nextPageToken;
  } while (pageToken);
  return files;
}

async function downloadFile(fileId, dest) {
  const res = await drive().files.get(
    { fileId, alt: "media", supportsAllDrives: true },
    { responseType: "stream" }
  );
  await pipeline(res.data, createWriteStream(dest));
}

// ---------- ไฟล์ต้นฉบับ (PDF / รูปภาพ) ----------

async function assertPdf(filePath) {
  const fh = await open(filePath, "r");
  try {
    const { buffer } = await fh.read(Buffer.alloc(5), 0, 5, 0);
    if (buffer.toString("latin1") !== "%PDF-") throw new Error("ไฟล์ไม่ใช่ PDF");
  } finally {
    await fh.close();
  }
}

async function pageCountOf(pdfPath) {
  // pdfinfo จะ error ถ้าไฟล์เสียหรือติดรหัสผ่าน
  const { stdout } = await run("pdfinfo", [pdfPath]);
  const n = Number(/Pages:\s+(\d+)/.exec(stdout)?.[1] || 0);
  if (!n) throw new Error("อ่านจำนวนหน้าไม่ได้");
  return n;
}

// จำนวนหน้าของไฟล์ต้นฉบับ: PDF ตามจริง รูปภาพ 1 หน้า
async function inspectSource(src) {
  try {
    if (src.kind === "pdf") {
      await assertPdf(src.path);
      return await pageCountOf(src.path);
    }
    const meta = await sharp(src.path).metadata();
    if (!IMAGE_FORMATS.has(meta.format)) throw new Error("ไม่ใช่ไฟล์รูปภาพที่รองรับ");
    return 1;
  } catch (e) {
    throw new Error(`${src.name}: ${e.message}`);
  }
}

// แปลงหน้าที่ pageNo ของไฟล์ต้นฉบับเป็น PNG แล้วคืน path
async function renderSourcePage(src, pageNo, base, dpi = DPI) {
  const png = `${base}.png`;
  if (src.kind === "pdf") {
    await run("pdftoppm", ["-f", `${pageNo}`, "-l", `${pageNo}`, "-r", `${dpi}`, "-png", "-singlefile", src.path, base]);
  } else {
    // หมุนตาม EXIF (รูปจากกล้อง/มือถือ)
    await sharp(src.path).rotate().png().toFile(png);
  }
  return png;
}

async function md5File(filePath) {
  const h = createHash("md5");
  for await (const chunk of createReadStream(filePath)) h.update(chunk);
  return h.digest("hex");
}

const webp = (src, width, quality = WEBP_QUALITY) =>
  src.clone().resize({ width, withoutEnlargement: true }).webp({ quality }).toBuffer();

// ---------- สร้างฉบับ ----------

// เอาไฟล์ต้นฉบับทุกไฟล์มาเรียงเป็นหน้าตามลำดับ (ไม่ต้องรวมเป็น PDF ก่อน ภาพจึงไม่ถูกบีบอัดซ้ำ)
// แปลงเป็นภาพ อัปขึ้น R2 เป็นเวอร์ชันใหม่ แล้วบันทึกเอกสาร + audit log
// pageOrder: ลำดับหน้าที่ Admin จัดเอง (เลขหน้าตามไฟล์ต้นฉบับ) ไม่มี = ตามไฟล์
// issueId: id ของเอกสาร (ไม่มี = เอกสารใหม่) daily: หนังสือพิมพ์รายวันจาก Drive
async function buildIssue(
  db,
  { issueId, issueDate, daily = false, category, sources, existing, sourceFile, work, actor, publishAt, issueTitle, settingsOverride, passwordHash, pageOrder }
) {
  const id = existing?._id ?? issueId ?? new ObjectId();
  const counts = [];
  for (const src of sources) counts.push(await inspectSource(src));
  const pageCount = counts.reduce((a, b) => a + b, 0);
  if (pageCount > MAX_PAGES) throw new Error(`จำนวนหน้ารวมเกิน ${MAX_PAGES} หน้า (${pageCount})`);

  // แต่ละเวอร์ชันอยู่คนละโฟลเดอร์ ไฟล์เวอร์ชันเก่าไม่ถูกเขียนทับ (ใช้เป็นประวัติ)
  const version = (existing?.version || 0) + 1;
  const prefix = `issues/${id}/v${version}`;
  const encKey = newEncKey();
  const pages = [];
  let cover;

  const sourcePages = sources.flatMap((src, i) => Array.from({ length: counts[i] }, (_, p) => ({ src, p: p + 1 })));
  const natural = sourcePages.map((_, i) => i + 1);
  const validOrder = pageOrder?.length === pageCount && natural.every((no) => pageOrder.includes(no));
  const order = validOrder ? pageOrder : natural;

  // แปลงทีละหน้าเพื่อประหยัดหน่วยความจำ (/tmp ของ Cloud Run อยู่ใน RAM)
  for (const [i, sourceNo] of order.entries()) {
    const n = i + 1;
    const { src, p } = sourcePages[sourceNo - 1];
    const png = await renderSourcePage(src, p, path.join(work, `p${n}`), n === 1 ? Math.max(DPI, COVER_DPI) : DPI);

    const img = sharp(png);
    const meta = await img.metadata();
    const images = {
      zoom: `${prefix}/pages/${n}-zoom.bin`,
      read: `${prefix}/pages/${n}-read.bin`,
      thumb: `${prefix}/pages/${n}-thumb.webp`,
    };
    // ภาพที่อ่านเนื้อหาได้เข้ารหัสไว้ ส่วนภาพย่อและปกแสดงด้วย <img> ตามปกติ
    for (const [size, width] of [["zoom", ZOOM_WIDTH], ["read", READ_WIDTH]])
      await putObject(images[size], encryptPage(encKey, images[size], await webp(img, width)), "application/octet-stream");
    await putObject(images.thumb, await webp(img, THUMB_WIDTH), "image/webp");

    if (n === 1) {
      cover = { large: `${prefix}/cover-large.webp`, thumb: `${prefix}/cover-thumb.webp` };
      await putObject(cover.large, await webp(img, COVER_LARGE_WIDTH, COVER_QUALITY), "image/webp");
      await putObject(cover.thumb, await webp(img, COVER_THUMB_WIDTH), "image/webp");
    }

    pages.push({ pageNo: n, sourceNo, width: meta.width, height: meta.height, images });
    await rm(png, { force: true });
  }

  // เอกสารเดิมเก็บ code เดิมไว้ ลิงก์ที่แชร์ไปแล้วจึงไม่เสีย
  const code = !daily && !existing?.code ? await nextIssueCode(db, category ?? existing?.category) : null;

  const now = new Date();
  await db.collection("issues").updateOne(
    { _id: id },
    {
      $set: {
        issueDate,
        ...(daily ? { daily: true } : {}),
        ...(category ? { category } : {}),
        ...(code ? { code } : {}),
        // ถ้าแอดมินถอนการเผยแพร่ไว้ ให้คงสถานะนั้น
        status: existing?.status === "unpublished" ? "unpublished" : "ready",
        // เวลาที่ Admin ตั้งตอนอัปโหลด > เวลาที่เคยเลื่อนไว้ > 05:00 ของวันนั้น
        publishAt: publishAt ?? existing?.publishAt ?? publishAtFor(issueDate),
        ...(issueTitle ? { issueTitle } : {}),
        // ค่า Flipbook จากหน้าสร้าง (ไม่ส่งมา เช่นฉบับจาก Drive = คงค่าเดิม)
        ...(settingsOverride ? { settingsOverride } : {}),
        // รหัสผ่านสำหรับอ่าน ต้องเขียนพร้อมฉบับ ไม่ให้มีช่วงที่เปิดอ่านได้โดยไม่ใส่รหัส (ฉบับจาก Drive = คงค่าเดิม)
        ...(passwordHash !== undefined ? { passwordHash } : {}),
        pageCount,
        pages,
        cover,
        sourceFile,
        version,
        storagePrefix: prefix,
        encKey,
        lastError: null,
        updatedAt: now,
      },
      $setOnInsert: { createdAt: now, ...(daily ? {} : { daily: false }) },
      $push: { files: { version, ...sourceFile, storagePrefix: prefix, encKey, processedAt: now } },
    },
    { upsert: true }
  );

  await db.collection("auditLogs").insertOne({
    actor,
    action: existing ? "issue.replaced" : "issue.created",
    targetType: "issue",
    targetId: String(id),
    before: existing ? { version: existing.version, md5: existing.sourceFile?.md5 } : null,
    after: { version, md5: sourceFile.md5, pageCount, ...(sourceFile.uploadId ? { uploadId: String(sourceFile.uploadId) } : {}) },
    at: now,
  });

  return { issueId: String(id), issueDate, issueTitle: issueTitle ?? existing?.issueTitle ?? null, version, pageCount };
}

async function withWorkDir(name, fn) {
  const work = path.join(os.tmpdir(), name);
  await rm(work, { recursive: true, force: true });
  await mkdir(work, { recursive: true });
  try {
    return await fn(work);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

const EXISTING_FIELDS = {
  version: 1,
  code: 1,
  category: 1,
  issueTitle: 1,
  status: 1,
  publishAt: 1,
  "sourceFile.md5": 1,
  "sourceFile.uploadId": 1,
  "sourceFile.modifiedTime": 1,
  "sourceFile.driveFileId": 1,
  "pages.pageNo": 1,
  "pages.sourceNo": 1,
};

// ---------- จาก Google Drive ----------

function processDriveFile(db, file, issueDate, existing) {
  // ประมวลผลไฟล์เดิมซ้ำ: คงลำดับหน้าที่ Admin จัดไว้ (ไฟล์ถูกแก้หรือเปลี่ยนไฟล์ = เริ่มจากลำดับตามไฟล์ใหม่)
  const sameFile =
    existing?.sourceFile?.driveFileId === file.id &&
    new Date(existing.sourceFile.modifiedTime).getTime() === new Date(file.modifiedTime).getTime();
  return withWorkDir(`ingest-${issueDate}`, async (work) => {
    const pdfPath = path.join(work, "source.pdf");
    await downloadFile(file.id, pdfPath);
    const result = await buildIssue(db, {
      issueDate,
      daily: true,
      category: existing?.category ?? DAILY_CATEGORY, // Admin อาจเปลี่ยนหมวดหมู่ไว้
      pageOrder: sameFile ? existing.pages?.map((p) => p.sourceNo ?? p.pageNo) : undefined,
      existing,
      work,
      actor: SYSTEM_ACTOR,
      sources: [{ path: pdfPath, kind: "pdf", name: file.name }],
      sourceFile: {
        driveFileId: file.id,
        name: file.name,
        md5: file.md5Checksum,
        size: Number(file.size || 0),
        modifiedTime: new Date(file.modifiedTime),
      },
    });
    return { file: file.name, ...result };
  });
}

// ---------- จากหน้า Admin (อัปโหลดหลายไฟล์) ----------

// จองงานแบบ atomic กัน worker 2 ตัว (สั่งรันทันที + รอบตี 1) ทำงานเดียวกันซ้อน
// คืน null ถ้างานไม่อยู่ในสถานะที่ทำได้
async function claimUpload(db, id, { force = false } = {}) {
  const stale = new Date(Date.now() - STALE_UPLOAD_MS);
  const claimable = force
    ? { status: { $in: ["queued", "processing", "failed"] } }
    : { $or: [{ status: { $in: ["queued", "failed"] } }, { status: "processing", startedAt: { $lt: stale } }] };
  return db
    .collection("uploads")
    .findOneAndUpdate(
      { _id: id, deletedAt: null, ...claimable }, // ไม่ทำไฟล์ที่อยู่ในถังขยะ (กู้คืนแล้วรอบถัดไปหยิบไปทำต่อ)
      { $set: { status: "processing", startedAt: new Date(), error: null } },
      { returnDocument: "after" }
    );
}

async function processUpload(db, upload) {
  const uploads = db.collection("uploads");
  const { issueId } = upload;
  const label =
    upload.files.length === 1 ? upload.files[0].name : `${upload.files[0].name} และอีก ${upload.files.length - 1} ไฟล์`;

  try {
    const result = await withWorkDir(`upload-${upload._id}`, async (work) => {
      const sources = [];
      for (const [i, f] of upload.files.entries()) {
        const p = path.join(work, `src-${i + 1}`);
        await downloadObject(f.key, p);
        sources.push({ path: p, kind: f.type === "application/pdf" ? "pdf" : "image", name: f.name });
      }

      // md5 รวมของทุกไฟล์ตามลำดับ: สลับลำดับก็นับเป็นคนละฉบับ
      const h = createHash("md5");
      for (const src of sources) h.update(await md5File(src.path));

      const existing = await db.collection("issues").findOne({ _id: issueId }, { projection: EXISTING_FIELDS });
      return buildIssue(db, {
        issueId,
        issueDate: upload.issueDate,
        category: upload.category,
        existing,
        work,
        sources,
        actor: { type: "user", id: upload.createdBy },
        publishAt: upload.publishAt,
        issueTitle: upload.issueTitle,
        settingsOverride: upload.settingsOverride,
        passwordHash: upload.passwordHash,
        pageOrder: upload.pageOrder,
        sourceFile: {
          uploadId: upload._id,
          name: label,
          md5: h.digest("hex"),
          size: upload.files.reduce((a, f) => a + (f.size || 0), 0),
          modifiedTime: upload.submittedAt ?? new Date(),
        },
      });
    });

    await uploads.updateOne(
      { _id: upload._id },
      { $set: { status: "done", version: result.version, pageCount: result.pageCount, finishedAt: new Date() } }
    );
    return { file: label, uploadId: String(upload._id), ...result };
  } catch (e) {
    await uploads.updateOne({ _id: upload._id }, { $set: { status: "failed", error: e.message, finishedAt: new Date() } });
    // ฉบับเดิม (ถ้ามี) ยังเปิดอ่านได้ตามปกติ แค่ขึ้น error ให้ Admin เห็น
    await db.collection("issues").updateOne({ _id: issueId }, { $set: { lastError: e.message, updatedAt: new Date() } });
    e.file = label;
    throw e;
  }
}

// โหมด upload <id>: API สั่ง Cloud Run Job รันทันทีหลัง Admin อัปโหลดไฟล์ครบ
async function uploadJob(db, id) {
  if (!ObjectId.isValid(id ?? "")) throw new Error(`upload id ไม่ถูกต้อง: ${id}`);
  const attempt = Number(process.env.CLOUD_RUN_TASK_ATTEMPT || 0);
  // retry ของ Cloud Run: รอบก่อนตายกลางทาง สถานะค้าง processing ให้ทำต่อได้
  const upload = await claimUpload(db, new ObjectId(id), { force: attempt > 0 });
  if (!upload) {
    console.log(`skip upload ${id}: ไม่มีงานที่รอทำ`);
    return;
  }

  const { insertedId } = await db.collection("jobs").insertOne({
    type: "upload",
    uploadId: upload._id,
    status: "running",
    startedAt: new Date(),
    attempt,
  });
  const results = [];
  const errors = [];
  try {
    results.push(await processUpload(db, upload));
  } catch (e) {
    console.error(e);
    errors.push({ file: e.file, issueId: String(upload.issueId), issueDate: upload.issueDate, error: e.message });
  }

  const status = errors.length ? "failed" : "succeeded";
  await db.collection("jobs").updateOne(
    { _id: insertedId },
    { $set: { status, finishedAt: new Date(), results, skipped: [], failures: errors } }
  );
  console.log(JSON.stringify({ status, results, errors }));

  if (errors.length) {
    await notify(`E-Newspaper: แปลงไฟล์ที่อัปโหลดล้มเหลว (${issueLabel(upload)})\n• ${errors[0].error}`);
    process.exitCode = 1;
  } else if (process.env.NOTIFY_SUCCESS === "true") {
    await notify(`E-Newspaper: พร้อมแล้ว ${issueLabel(results[0])} (${results[0].pageCount} หน้า, อัปโหลดจากหน้า Admin)`);
  }
}

// ---------- Ingest (รอบตี 1) ----------

async function ingest(db) {
  const { insertedId } = await db.collection("jobs").insertOne({
    type: "ingest",
    status: "running",
    startedAt: new Date(),
    attempt: Number(process.env.CLOUD_RUN_TASK_ATTEMPT || 0),
  });

  const results = [];
  const skipped = [];
  const errors = [];

  try {
    const files = await listDriveFiles();

    // ถ้ามีหลายไฟล์ของวันเดียวกัน ใช้ไฟล์ที่แก้ไขล่าสุด
    const byDate = new Map();
    for (const f of files) {
      const issueDate = parseThaiFileName(f.name);
      if (!issueDate) {
        skipped.push({ file: f.name, reason: "ชื่อไฟล์ไม่ตรงรูปแบบ DDMMYY.pdf (ปี พ.ศ.)" });
        continue;
      }
      const prev = byDate.get(issueDate);
      if (!prev || new Date(f.modifiedTime) > new Date(prev.modifiedTime)) byDate.set(issueDate, f);
    }

    for (const [issueDate, f] of byDate) {
      const existing = await db.collection("issues").findOne({ issueDate, daily: true }, { projection: EXISTING_FIELDS });
      if (existing?.sourceFile?.md5 && existing.sourceFile.md5 === f.md5Checksum) continue; // ไม่เปลี่ยน
      // ฉบับที่ Admin อัปโหลดแทนแล้ว: ใช้ไฟล์จาก Drive เฉพาะเมื่อแก้ไขหลังการอัปโหลดนั้น
      if (existing?.sourceFile?.uploadId && new Date(f.modifiedTime) <= existing.sourceFile.modifiedTime) continue;

      try {
        console.log(`processing ${f.name} -> ${issueDate}`);
        results.push(await processDriveFile(db, f, issueDate, existing));
      } catch (e) {
        console.error(`failed ${f.name}`, e);
        errors.push({ file: f.name, issueDate, error: e.message });
        await db.collection("issues").updateOne(
          { issueDate, daily: true },
          { $set: { lastError: e.message, updatedAt: new Date() } }
        );
      }
    }
  } catch (e) {
    console.error(e);
    errors.push({ error: e.message });
  }

  // งานอัปโหลดที่ยังไม่ได้ทำ (สั่งรันทันทีไม่สำเร็จ หรือรันบนเครื่อง dev ที่ไม่มี Cloud Run)
  try {
    const pending = await db
      .collection("uploads")
      .find({ status: { $in: ["queued", "processing"] } }, { projection: { _id: 1 } })
      .sort({ submittedAt: 1 })
      .toArray();
    for (const { _id } of pending) {
      const upload = await claimUpload(db, _id);
      if (!upload) continue;
      try {
        console.log(`processing upload ${_id} -> ${upload.issueId}`);
        results.push(await processUpload(db, upload));
      } catch (e) {
        console.error(`failed upload ${_id}`, e);
        errors.push({ file: e.file, issueId: String(upload.issueId), issueDate: upload.issueDate, error: e.message });
      }
    }
  } catch (e) {
    console.error(e);
    errors.push({ error: e.message });
  }

  const status = errors.length ? "failed" : "succeeded";
  await db.collection("jobs").updateOne(
    { _id: insertedId },
    { $set: { status, finishedAt: new Date(), results, skipped, failures: errors } }
  );

  console.log(JSON.stringify({ status, results, skipped, errors }));

  if (errors.length) {
    const lines = errors.map((e) => `• ${e.file ?? "-"}: ${e.error}`).join("\n");
    await notify(`E-Newspaper: ดึง/แปลงไฟล์ล้มเหลว\n${lines}`);
    process.exitCode = 1; // ให้ Cloud Run retry (ไฟล์ที่สำเร็จแล้วจะถูกข้าม)
  }
  if (skipped.length) {
    await notify(`E-Newspaper: ข้ามไฟล์ที่ชื่อไม่ถูกต้อง\n${skipped.map((s) => `• ${s.file}`).join("\n")}`);
  }
  if (results.length && process.env.NOTIFY_SUCCESS === "true") {
    await notify(`E-Newspaper: พร้อมแล้ว ${results.map((r) => `${issueLabel(r)} (${r.pageCount} หน้า)`).join(", ")}`);
  }
}

// ---------- Check (ก่อนเวลาเผยแพร่) ----------

async function checkToday(db) {
  const issueDate = todayInBangkok();
  const issue = await db.collection("issues").findOne(
    { issueDate, daily: true },
    { projection: { status: 1, pageCount: 1, lastError: 1 } }
  );

  if (!issue) {
    await notify(`E-Newspaper: ยังไม่มีฉบับวันที่ ${issueDate} ในระบบ ตรวจไฟล์ใน Google Drive`);
  } else if (issue.status !== "ready" || !issue.pageCount) {
    await notify(
      `E-Newspaper: ฉบับ ${issueDate} ยังไม่พร้อม (สถานะ: ${issue.status}${issue.lastError ? `, error: ${issue.lastError}` : ""})`
    );
  } else {
    console.log(`issue ${issueDate} ready (${issue.pageCount} pages)`);
  }
}

// ---------- main ----------

async function main() {
  const mode = process.argv[2] || process.env.MODE || "ingest";
  const db = await getDB();
  await ensureIndexes(db);
  if (mode === "check") await checkToday(db);
  else if (mode === "upload") await uploadJob(db, process.argv[3] || process.env.UPLOAD_ID);
  else await ingest(db);
}

main()
  .catch(async (e) => {
    console.error(e);
    await notify(`E-Newspaper worker ล้มเหลว: ${e.message}`);
    process.exitCode = 1;
  })
  .finally(closeDB);
