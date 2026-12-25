import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseEnv, promisify } from "node:util";

// สั่ง Cloud Run Job ของ worker ให้รันทันที (เช่น หลัง Admin อัปโหลดไฟล์)
// WORKER_JOB = projects/<project>/locations/<region>/jobs/<job>
// service account ของ API ต้องมีสิทธิ์ run.jobs.runWithOverrides (เช่น roles/run.developer เฉพาะ job นี้)
// ถ้าไม่ได้ตั้ง: ตอน dev รัน worker ในเครื่องผ่าน Docker แทน (ต้องเปิด Docker, มี worker/.env
// และ build image ไว้แล้ว: docker build -t cypenewsflip-worker worker)
// บน production คืน false: worker รอบปกติจะหยิบงานที่ค้างไปทำเอง
const METADATA_TOKEN_URL =
  "http://metadata.google.internal/computeMetadata/v1/instance/service-account/default/token";

const WORKER_DIR = path.resolve(import.meta.dirname, "../../worker");
const WORKER_IMAGE = "cypenewsflip-worker";
const CONTAINER_CREDENTIALS = "/secrets/google.json";
const run = promisify(execFile);

// container ทำงานแยกจาก API (-d) จึงแปลงไฟล์ต่อจนจบแม้ --watch รีสตาร์ท API
async function runLocalWorker(args) {
  try {
    const workerEnv = parseEnv(await readFile(path.join(WORKER_DIR, ".env"), "utf8"));
    const { GOOGLE_APPLICATION_CREDENTIALS: credentials, ...shared } = workerEnv;
    // ส่งแค่ชื่อตัวแปร (-e KEY) docker อ่านค่าจาก env ของตัวเอง ความลับจึงไม่โผล่ใน command line
    const docker = ["run", "-d", "--rm", ...Object.keys(shared).flatMap((key) => ["-e", key])];
    docker.push("-e", "TELEGRAM_BOT_TOKEN="); // งานในเครื่องไม่ต้องแจ้งเตือนเข้ากลุ่มจริง
    // ใช้โค้ดล่าสุดในเครื่อง ต้อง build ใหม่เฉพาะตอน package หรือ Dockerfile เปลี่ยน
    docker.push("--mount", `type=bind,source=${path.join(WORKER_DIR, "src")},target=/backend-app/src,readonly`);
    if (credentials) {
      const source = path.resolve(WORKER_DIR, credentials);
      docker.push("--mount", `type=bind,source=${source},target=${CONTAINER_CREDENTIALS},readonly`);
      docker.push("-e", `GOOGLE_APPLICATION_CREDENTIALS=${CONTAINER_CREDENTIALS}`);
    }
    // env ของ API มาก่อน worker/.env จึงใช้ฐานข้อมูลและ R2 เดียวกับ API เสมอ
    await run("docker", [...docker, WORKER_IMAGE, ...args], { env: { ...shared, ...process.env } });
    return true;
  } catch (e) {
    console.error("start local worker failed", e.stderr || e.message);
    return false;
  }
}

export async function runWorker(args) {
  const job = process.env.WORKER_JOB;
  if (!job) return process.env.NODE_ENV === "production" ? false : runLocalWorker(args);
  try {
    const tokenRes = await fetch(METADATA_TOKEN_URL, { headers: { "Metadata-Flavor": "Google" } });
    if (!tokenRes.ok) throw new Error(`metadata token ${tokenRes.status}`);
    const { access_token } = await tokenRes.json();

    const res = await fetch(`https://run.googleapis.com/v2/${job}:run`, {
      method: "POST",
      headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ overrides: { containerOverrides: [{ args }] } }),
    });
    if (!res.ok) throw new Error(`run job ${res.status}: ${await res.text()}`);
    return true;
  } catch (e) {
    console.error("trigger worker failed", e);
    return false;
  }
}
