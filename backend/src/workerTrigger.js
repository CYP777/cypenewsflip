// สั่ง Cloud Run Job ของ worker ให้รันทันที (เช่น หลัง Admin อัปโหลดไฟล์)
// WORKER_JOB = projects/<project>/locations/<region>/jobs/<job>
// service account ของ API ต้องมีสิทธิ์ run.jobs.runWithOverrides (เช่น roles/run.developer เฉพาะ job นี้)
// ถ้าไม่ได้ตั้ง (ตอน dev) คืน false: worker รอบปกติ (npm run ingest) จะหยิบงานที่ค้างไปทำเอง
const METADATA_TOKEN_URL =
  "http://metadata.google.internal/computeMetadata/v1/instance/service-account/default/token";

export async function runWorker(args) {
  const job = process.env.WORKER_JOB;
  if (!job) return false;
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
