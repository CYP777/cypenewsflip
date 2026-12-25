// ตั้ง CORS ของ bucket R2 (รันครั้งเดียวต่อ bucket) ให้หน้าเว็บของเรา
//   PUT ไฟล์ขึ้นตรง ๆ จากหน้า Admin และ GET ภาพหน้าที่เข้ารหัสมาถอดในหน้าอ่าน
//   npm run r2:cors              -> ใช้ origin จาก CORS_ORIGINS ใน .env
//   npm run r2:cors -- --show    -> ดูค่าปัจจุบันอย่างเดียว
// token ของ backend (Object Read & Write) แก้ค่า bucket ไม่ได้: ใช้ token สิทธิ์ Admin Read & Write ชั่วคราว
// ผ่าน R2_ADMIN_ACCESS_KEY_ID / R2_ADMIN_SECRET_ACCESS_KEY หรือตั้งใน Cloudflare Dashboard แทน
import { GetBucketCorsCommand, PutBucketCorsCommand, S3Client } from "@aws-sdk/client-s3";

const client = new S3Client({
  region: "auto",
  endpoint: process.env.R2_ENDPOINT,
  credentials: {
    accessKeyId: process.env.R2_ADMIN_ACCESS_KEY_ID || process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_ADMIN_SECRET_ACCESS_KEY || process.env.R2_SECRET_ACCESS_KEY,
  },
});
const origins = (process.env.CORS_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
const rules = [{ AllowedOrigins: origins, AllowedMethods: ["PUT", "GET"], AllowedHeaders: ["content-type"], MaxAgeSeconds: 3600 }];

function explainAccessDenied() {
  console.error(`R2 ปฏิเสธ (403): token นี้ไม่มีสิทธิ์แก้ค่า bucket
ทางเลือก:
  1) Cloudflare Dashboard > R2 > ${Bucket} > Settings > CORS Policy แล้ววาง:
${JSON.stringify(rules, null, 2)}
  2) รันด้วย token สิทธิ์ Admin Read & Write ชั่วคราว: ตั้ง R2_ADMIN_ACCESS_KEY_ID และ R2_ADMIN_SECRET_ACCESS_KEY`);
  process.exit(1);
}
const Bucket = process.env.R2_BUCKET;

async function show() {
  try {
    const { CORSRules } = await client.send(new GetBucketCorsCommand({ Bucket }));
    console.log(JSON.stringify(CORSRules, null, 2));
  } catch (e) {
    if (e.name === "NoSuchCORSConfiguration") console.log("ยังไม่มี CORS");
    else throw e;
  }
}

try {
  if (!process.argv.includes("--show")) {
    if (!origins.length) throw new Error("ยังไม่ได้ตั้ง CORS_ORIGINS");
    await client.send(
      new PutBucketCorsCommand({
        Bucket,
        CORSConfiguration: {
          CORSRules: rules,
        },
      })
    );
    console.log(`ตั้ง CORS ให้ ${Bucket}: PUT, GET จาก ${origins.join(", ")}`);
  }
  await show();
} catch (e) {
  if (e?.Code === "AccessDenied" || e?.$metadata?.httpStatusCode === 403) explainAccessDenied();
  throw e;
}
