import { User } from "../models/index.js";

// สร้างหรืออัปเดตสมาชิกจาก claims ของ OAuth องค์กร (ใช้ทั้งตอน login และตอนรับ token จากหน้า embed)
export const upsertOAuthUser = (claims) =>
  User.findOneAndUpdate(
    { oauthSub: claims.sub },
    {
      $set: { email: claims.email },
      // ชื่อจากองค์กรใช้เป็นค่าเริ่มต้นเท่านั้น หลังจากนั้นผู้ใช้แก้เองได้ (PATCH /api/auth/me)
      $setOnInsert: { firstName: claims.given_name, lastName: claims.family_name },
    },
    { upsert: true, returnDocument: "after", runValidators: true }
  );
