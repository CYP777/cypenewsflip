import { formatIssueDate } from "@/lib/date";

// ชื่อที่แสดงของเอกสาร: ชื่อที่ตั้งไว้ หรือ "ฉบับ<วันที่>" (หนังสือพิมพ์รายวันจาก Drive ไม่มีชื่อ)
export const issueLabel = (it) => it.issueTitle || `ฉบับ${formatIssueDate(it.issueDate)}`;

// หน้าแก้ไขใช้ชื่อไฟล์เป็น URL (ไม่มีชื่อใช้ id) ผู้เรียกต้องส่ง id ใน state ด้วย เพราะชื่อซ้ำกันได้
export const editPath = (upload) => `/admin/edit/${encodeURIComponent(upload.issueTitle || upload.id)}`;
