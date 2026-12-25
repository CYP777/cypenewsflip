import { S3Client, CopyObjectCommand, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const client = new S3Client({
  region: "auto",
  endpoint: process.env.R2_ENDPOINT,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  },
  // SDK ใส่ checksum ของ body ลงใน signed URL เองโดยค่าเริ่มต้น (เป็น checksum ของ body ว่าง)
  // ทำให้ PUT ไฟล์จริงจากเบราว์เซอร์ถูกปฏิเสธ: คำนวณเฉพาะเมื่อ API บังคับ
  requestChecksumCalculation: "WHEN_REQUIRED",
});
const Bucket = () => process.env.R2_BUCKET;

// สร้าง Signed URL สำหรับเปิดไฟล์ใน R2 แบบมีวันหมดอายุ (หน่วย: วินาที)
// downloadName: ให้เบราว์เซอร์บันทึกเป็นไฟล์ชื่อนี้แทนการเปิดดู
export function signGet(key, expiresIn = 300, downloadName) {
  const command = new GetObjectCommand({
    Bucket: Bucket(),
    Key: key,
    ...(downloadName && { ResponseContentDisposition: attachment(downloadName) }),
  });
  return getSignedUrl(client, command, { expiresIn });
}
// ชื่อไฟล์ภาษาไทยต้องเข้ารหัสแบบ RFC 5987
const attachment = (name) =>
  `attachment; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;

// อัปไฟล์จาก API (เช่น รูปโปรไฟล์ PDF รวมหน้า) ทับไฟล์เดิมที่ key เดียวกัน
export async function putObject(key, body, contentType) {
  await client.send(new PutObjectCommand({ Bucket: Bucket(), Key: key, Body: body, ContentType: contentType }));
}

export async function deleteObject(key) {
  await client.send(new DeleteObjectCommand({ Bucket: Bucket(), Key: key }));
}

// Signed URL ให้เบราว์เซอร์ PUT ไฟล์ขึ้น R2 ตรง ๆ (ต้องส่ง Content-Type ตรงกับที่เซ็นไว้)
export function signPut(key, contentType, expiresIn = 1800) {
  return getSignedUrl(client, new PutObjectCommand({ Bucket: Bucket(), Key: key, ContentType: contentType }), {
    expiresIn,
  });
}

// ขนาดไฟล์ใน R2 หรือ null ถ้าไม่มีไฟล์
export async function objectSize(key) {
  try {
    const head = await client.send(new HeadObjectCommand({ Bucket: Bucket(), Key: key }));
    return head.ContentLength ?? 0;
  } catch (e) {
    if (e.$metadata?.httpStatusCode === 404 || e.name === "NotFound") return null;
    throw e;
  }
}

// อ่านไฟล์เป็น stream -> { body, size }
export async function getObjectStream(key) {
  const res = await client.send(new GetObjectCommand({ Bucket: Bucket(), Key: key }));
  return { body: res.Body, size: res.ContentLength };
}

// คัดลอกไฟล์ภายใน bucket (ทำบน R2 เอง ไม่ต้องดาวน์โหลดผ่าน API)
export async function copyObject(from, to) {
  await client.send(new CopyObjectCommand({ Bucket: Bucket(), CopySource: `${Bucket()}/${from}`, Key: to }));
}
