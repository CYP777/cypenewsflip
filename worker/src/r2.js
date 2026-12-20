import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";

const client = new S3Client({
  region: "auto",
  endpoint: process.env.R2_ENDPOINT,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  },
});

export async function putObject(key, body, contentType) {
  await client.send(
    new PutObjectCommand({
      Bucket: process.env.R2_BUCKET,
      Key: key,
      Body: body,
      ContentType: contentType,
      CacheControl: "private, max-age=3600",
    })
  );
}
// ดาวน์โหลดไฟล์จาก R2 ลงดิสก์ (ไฟล์ที่ Admin อัปโหลดจากหน้าเว็บ)
export async function downloadObject(key, dest) {
  const res = await client.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET, Key: key }));
  await pipeline(res.Body, createWriteStream(dest));
}
