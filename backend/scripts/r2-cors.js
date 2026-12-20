// ตั้ง CORS ของ bucket R2 ให้เบราว์เซอร์ PUT ไฟล์ขึ้นตรง ๆ จากหน้า Admin ได้ (รันครั้งเดียวต่อ bucket)
//   npm run r2:cors              -> ใช้ origin จาก CORS_ORIGINS ใน .env
//   npm run r2:cors -- --show    -> ดูค่าปัจจุบันอย่างเดียว
import { GetBucketCorsCommand, PutBucketCorsCommand, S3Client } from "@aws-sdk/client-s3";

const client = new S3Client({
  region: "auto",
  endpoint: process.env.R2_ENDPOINT,
  credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY },
});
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

if (!process.argv.includes("--show")) {
  const origins = (process.env.CORS_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!origins.length) throw new Error("ยังไม่ได้ตั้ง CORS_ORIGINS");
  await client.send(
    new PutBucketCorsCommand({
      Bucket,
      CORSConfiguration: {
        CORSRules: [{ AllowedOrigins: origins, AllowedMethods: ["PUT"], AllowedHeaders: ["content-type"], MaxAgeSeconds: 3600 }],
      },
    })
  );
  console.log(`ตั้ง CORS ให้ ${Bucket}: PUT จาก ${origins.join(", ")}`);
}
await show();
