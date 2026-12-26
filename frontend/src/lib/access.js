// การมองเห็นของเอกสาร (เป็นชั้นเพิ่มจากสิทธิ์ที่เว็บแม่ให้: คนนอกอ่านไม่ได้ทุกแบบ)
// status: "pending" = เร็ว ๆ นี้ (เลือกไม่ได้)
export const ACCESS_OPTIONS = [
  { id: "open", label: "สาธารณะ", description: "ผู้อ่านจากเว็บไซต์ที่ฝังอ่านได้ทุกคน ไม่ต้องใส่รหัสผ่าน" },
  { id: "restrict_password", label: "เข้ารหัส", description: "ผู้อ่านต้องใส่รหัสผ่านของเอกสารนี้ก่อน" },
  { id: "verify_email", label: "ยืนยันอีเมล (เร็ว ๆ นี้)", description: "ผู้อ่านต้องยืนยันอีเมลก่อน", status: "pending" },
];

// ตรงกับ backend/src/issuePassword.js
export const PASSWORD_MIN = 6;
export const PASSWORD_MAX = 100;

// รหัสผ่านที่ระบบสุ่มให้ ไม่ใช้ตัวที่อ่านสับสน (i l o 0 1)
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
export const randomPassword = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(8)), (n) => LETTERS[n % LETTERS.length]).join("");
