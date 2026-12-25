// ตรงกับ role ใน backend/src/models/User.js (ไม่มี role = รอกำหนดบทบาท)
export const ROLE_LABELS = { admin: "ผู้ดูแลระบบ", editor: "บรรณาธิการ" };

export const fullNameOf = ({ firstName, lastName }) => `${firstName ?? ""} ${lastName ?? ""}`.trim();

// อักษรย่อแทนรูปโปรไฟล์ ข้ามสระหน้า (เ แ โ ใ ไ) เช่น "เอก" -> "อ"
export const initialOf = (member) =>
  (fullNameOf(member) || member.userName || "").match(/[\p{L}\p{N}]/gu)?.find((c) => !/[เ-ไ]/.test(c))?.toUpperCase();
