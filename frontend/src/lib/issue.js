import { formatIssueDate } from "@/lib/date";

// ชื่อที่แสดงของเอกสาร: ชื่อที่ตั้งไว้ หรือ "ฉบับ<วันที่>" (หนังสือพิมพ์รายวันจาก Drive ไม่มีชื่อ)
export const issueLabel = (it) => it.issueTitle || `ฉบับ${formatIssueDate(it.issueDate)}`;

// ไฟล์ที่ตัวเองอัปโหลด (ไม่ใช่จาก Drive หรือของคนอื่น): ลบและดาวน์โหลดได้
export const isOwnUpload = (file) => !file.fromDrive && file.own !== false;

// หน้าแก้ไขใช้ชื่อไฟล์เป็น URL (ไม่มีชื่อใช้ id) ผู้เรียกต้องส่ง id ใน state ด้วย เพราะชื่อซ้ำกันได้
// ฉบับจาก Drive และไฟล์ของคนอื่นใช้ id เสมอ เพราะหน้าแก้ไขค้นจากชื่อได้เฉพาะไฟล์ที่ตัวเองอัปโหลด
export const editPath = (file) =>
  `/admin/edit/${encodeURIComponent((isOwnUpload(file) && file.issueTitle) || file.id)}`;
