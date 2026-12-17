// E-Newspaper worker
//   node src/index.js          -> ingest: ดึง PDF จาก Drive แปลงเป็นภาพ อัปขึ้น R2 บันทึก Mongo
//   node src/index.js check    -> ตรวจว่าฉบับวันนี้พร้อมก่อนเวลาเผยแพร่ ถ้าไม่พร้อมแจ้ง Telegram
import { drive as driveApi, auth as gauth } from "@googleapis/drive";
import { createWriteStream } from "node:fs";
import { mkdir, rm, open } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

import { getDB, closeDB, ensureIndexes } from "./db.js";
import { putObject } from "./r2.js";
import { notify } from "./telegram.js";
import { parseThaiFileName, publishAtFor, todayInBangkok } from "./dates.js";

const run = promisify(execFile);

const DPI = Number(process.env.RENDER_DPI || 200);
const ZOOM_WIDTH = Number(process.env.ZOOM_WIDTH || 2400);
const READ_WIDTH = Number(process.env.READ_WIDTH || 1200);
const THUMB_WIDTH = Number(process.env.THUMB_WIDTH || 200);
const COVER_THUMB_WIDTH = Number(process.env.COVER_THUMB_WIDTH || 300);
const WEBP_QUALITY = Number(process.env.WEBP_QUALITY || 80);
const MAX_PAGES = 200;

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

// ---------- PDF ----------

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
  if (n > MAX_PAGES) throw new Error(`จำนวนหน้ามากผิดปกติ (${n})`);
  return n;
}

const webp = (src, width) =>
  src.clone().resize({ width, withoutEnlargement: true }).webp({ quality: WEBP_QUALITY }).toBuffer();

// ---------- Ingest ----------

async function processFile(db, file, issueDate, existing) {
  const work = path.join(os.tmpdir(), `ingest-${issueDate}`);
  await rm(work, { recursive: true, force: true });
  await mkdir(work, { recursive: true });

  try {
    const pdfPath = path.join(work, "source.pdf");
    await downloadFile(file.id, pdfPath);
    await assertPdf(pdfPath);
    const pageCount = await pageCountOf(pdfPath);

    // แต่ละเวอร์ชันอยู่คนละโฟลเดอร์ ไฟล์เวอร์ชันเก่าไม่ถูกเขียนทับ (ใช้เป็นประวัติ)
    const version = (existing?.version || 0) + 1;
    const prefix = `issues/${issueDate}/v${version}`;
    const pages = [];
    let cover;

    // แปลงทีละหน้าเพื่อประหยัดหน่วยความจำ (/tmp ของ Cloud Run อยู่ใน RAM)
    for (let n = 1; n <= pageCount; n++) {
      const base = path.join(work, `p${n}`);
      await run("pdftoppm", ["-f", `${n}`, "-l", `${n}`, "-r", `${DPI}`, "-png", "-singlefile", pdfPath, base]);
      const png = `${base}.png`;

      const src = sharp(png);
      const meta = await src.metadata();
      const images = {
        zoom: `${prefix}/pages/${n}-zoom.webp`,
        read: `${prefix}/pages/${n}-read.webp`,
        thumb: `${prefix}/pages/${n}-thumb.webp`,
      };
      await putObject(images.zoom, await webp(src, ZOOM_WIDTH), "image/webp");
      await putObject(images.read, await webp(src, READ_WIDTH), "image/webp");
      await putObject(images.thumb, await webp(src, THUMB_WIDTH), "image/webp");

      if (n === 1) {
        cover = { large: images.read, thumb: `${prefix}/cover-thumb.webp` };
        await putObject(cover.thumb, await webp(src, COVER_THUMB_WIDTH), "image/webp");
      }

      pages.push({ pageNo: n, width: meta.width, height: meta.height, images });
      await rm(png, { force: true });
    }

    const now = new Date();
    const sourceFile = {
      driveFileId: file.id,
      name: file.name,
      md5: file.md5Checksum,
      size: Number(file.size || 0),
      modifiedTime: new Date(file.modifiedTime),
    };

    await db.collection("issues").updateOne(
      { issueDate },
      {
        $set: {
          issueDate,
          // ถ้าแอดมินถอนการเผยแพร่ไว้ ให้คงสถานะนั้น
          status: existing?.status === "unpublished" ? "unpublished" : "ready",
          // ถ้าแอดมินเลื่อนเวลาไว้ ให้คงเวลานั้น
          publishAt: existing?.publishAt ?? publishAtFor(issueDate),
          pageCount,
          pages,
          cover,
          sourceFile,
          version,
          storagePrefix: prefix,
          lastError: null,
          updatedAt: now,
        },
        $setOnInsert: { createdAt: now },
        $push: { files: { version, ...sourceFile, storagePrefix: prefix, processedAt: now } },
      },
      { upsert: true }
    );

    await db.collection("auditLogs").insertOne({
      actor: { type: "system", id: "ingest-job" },
      action: existing ? "issue.replaced" : "issue.created",
      targetType: "issue",
      targetId: issueDate,
      before: existing ? { version: existing.version, md5: existing.sourceFile?.md5 } : null,
      after: { version, md5: sourceFile.md5, pageCount },
      at: now,
    });

    return { file: file.name, issueDate, version, pageCount };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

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
      const existing = await db.collection("issues").findOne(
        { issueDate },
        { projection: { version: 1, status: 1, publishAt: 1, "sourceFile.md5": 1 } }
      );
      if (existing?.sourceFile?.md5 && existing.sourceFile.md5 === f.md5Checksum) continue; // ไม่เปลี่ยน

      try {
        console.log(`processing ${f.name} -> ${issueDate}`);
        results.push(await processFile(db, f, issueDate, existing));
      } catch (e) {
        console.error(`failed ${f.name}`, e);
        errors.push({ file: f.name, issueDate, error: e.message });
        await db.collection("issues").updateOne(
          { issueDate },
          { $set: { lastError: e.message, updatedAt: new Date() } }
        );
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
    await notify(`E-Newspaper: พร้อมแล้ว ${results.map((r) => `${r.issueDate} (${r.pageCount} หน้า)`).join(", ")}`);
  }
}

// ---------- Check (ก่อนเวลาเผยแพร่) ----------

async function checkToday(db) {
  const issueDate = todayInBangkok();
  const issue = await db.collection("issues").findOne(
    { issueDate },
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
  else await ingest(db);
}

main()
  .catch(async (e) => {
    console.error(e);
    await notify(`E-Newspaper worker ล้มเหลว: ${e.message}`);
    process.exitCode = 1;
  })
  .finally(closeDB);
