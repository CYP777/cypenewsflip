# สรุปสถานะงาน cypenewsflip

> อัปเดต 20 ธ.ค. 2026 · branch `feat/web` · รายละเอียดเต็มดูที่ [PLAN.md](PLAN.md)

## สถานะโปรเจกต์

ตอนนี้อยู่ในเฟส 1 (ระบบหลักครบวงจร) กำหนดส่ง 15 ม.ค. 2027 และตามแผนเร็วกว่ากำหนดราว 2–3 วันทำงาน

| สถานะ | งาน |
| --- | --- |
| ✅ เสร็จแล้ว | Infra (R2 + GCP + Atlas), Cron ดึง PDF จาก Drive, แปลง PDF เป็น WebP, ตั้งเวลาเผยแพร่ 05:00 + แจ้งเตือน Telegram, Flipbook Reader, Toolbar, หน้าฉบับล่าสุด/คลังย้อนหลัง, Admin Dashboard + อัปโหลดหลายไฟล์, Embed iframe + token จากเว็บแม่ (P2.1) |
| 🔵 รอองค์กร | Login OAuth/OIDC: โค้ดเสร็จและทดสอบกับ IdP จำลองแล้ว ยังรอ client ID/secret จริง |
| 🟡 ทำไปบางส่วน | Audit log: worker บันทึกแล้ว แต่ยังไม่มีหน้าดูใน Admin · ลายน้ำ: แบบจาง/เห็นชัด/ไม่ใส่ มีแล้ว เหลือเครื่องมือ forensic |
| ⬜ ยังไม่เริ่ม | เข้ารหัสภาพ, Load test/Security test, deploy ขึ้น Cloud Run, UAT |
| ❌ ยกเลิก | ระบบสมาชิกและชำระเงิน: ย้ายไปอยู่ที่เว็บแม่ (ดู PLAN ข้อ 1) |

## สถาปัตยกรรม

```
Google Drive ──(ตี 1)──> Worker (Cloud Run Job) ──> R2 (WebP, private)
                              │                         ▲ Signed URL 5 นาที
                              ▼                         │
                         MongoDB Atlas <──── API (Express, Cloud Run) <──── React (Vite)
                              ▲
                    Telegram ◄┘ แจ้งเตือนเมื่อล้มเหลว
```

## Flow ที่ 1: ระบบอัตโนมัติรายคืน (ฉบับจาก Drive)

1. **ราว 22:00** ฝ่ายผลิตอัปโหลด PDF ลง Drive โดยตั้งชื่อเป็น `DDMMYY.pdf` ปี พ.ศ. เช่น `251169.pdf`
2. **01:00–03:30** worker โหมด `ingest` รันทุก 30 นาที ดึงไฟล์ใหม่หรือไฟล์ที่ถูกแทนที่ โดยเช็กด้วย md5 ไฟล์ที่ทำไปแล้วจะข้าม
3. แปลงทีละหน้าเป็น WebP 4 ขนาด:
   - ขนาดอ่าน 1200px
   - ขนาดซูม 2400px
   - Thumbnail 200px
   - หน้าปก 300px
4. อัปขึ้น R2 ที่ `issues/<date>/v<version>/` เวอร์ชันเก่าเก็บไว้เป็นประวัติ จากนั้นบันทึก `issues`, `jobs` และ `auditLogs`
5. **04:30** worker เช็กว่าฉบับวันนี้พร้อมหรือยัง ถ้ายังไม่พร้อมจะแจ้ง Telegram
6. **05:00** ฉบับขึ้นให้อ่านเอง ไม่ต้องมี cron แยก เพราะ API แสดงเฉพาะฉบับที่ `status: "ready"` และ `publishAt <= now` (ดู `backend/src/routes/issue.js`)
7. ถ้าล้มเหลวจะแจ้ง Telegram ทันที และ Cloud Run จะ retry ให้อีก 2 ครั้ง

## Flow ที่ 2: อัปโหลดจากหน้า Admin (`/admin/create`)

1. เพิ่มไฟล์ PDF, JPG, PNG หรือ WebP ได้ไม่เกิน 50 ไฟล์ รวมไม่เกิน 100MB และไม่เกิน 200 หน้า
2. แต่ละไฟล์อัปขึ้น R2 ทันทีด้วย signed PUT URL (`POST /api/admin/upload-files`) ไปที่ `uploads/staging/<user>/` โดยไม่ผ่าน API เพราะ Cloud Run จำกัดขนาด request ที่ 32MB
3. ระหว่างอัปโหลดจัดลำดับไฟล์ได้ (ลาก, ลูกศร หรือเรียงอัตโนมัติตามชื่อ) ตั้งวันที่ฉบับ และตั้งเวลาเผยแพร่ (ค่าเริ่มต้น 05:00)
4. กด **"รวมไฟล์และแปลงเป็น Flipbook"** จะเรียก `POST /api/admin/uploads`:
   - API ตรวจขนาดไฟล์ใน R2 ว่าตรงกัน และเช็กว่าไม่มีงานอัปโหลดของวันเดียวกันค้างอยู่ (ถ้ามีตอบ 409)
   - สร้างรายการ `Upload` สถานะ `queued`
   - สั่ง Cloud Run Job `upload <id>` (`backend/src/workerTrigger.js`) ถ้าสั่งไม่สำเร็จ รอบ ingest ถัดไปจะหยิบไปทำเอง
5. worker เรียงไฟล์เป็นหน้าตามลำดับ โดยไม่รวมเป็น PDF ก่อน ภาพจึงไม่ถูกบีบอัดซ้ำ แล้วแปลงเหมือน Flow ที่ 1 ออกมาเป็นเวอร์ชันใหม่ของฉบับ
6. สถานะของ Upload เดินแบบนี้: `queued` → `processing` → `done` หรือ `failed`

## Flow ที่ 3: การจัดการใน Admin Dashboard (`/admin`)

- แท็บ **สถานะ Flow** (`/admin/jobs`) ดูผลการรัน worker 20 รอบล่าสุด จาก `GET /api/admin/jobs`
- `GET /api/admin/issues?month=` ดูรายการฉบับในเดือนนั้น
- `PATCH /api/admin/issues/:id` ถอนหรือเผยแพร่ใหม่ (`unpublished` / `ready`) และเลื่อนเวลา `publishAt` ทุกครั้งบันทึกลง audit log (เมนู ⋮ ของไฟล์)
- `POST /api/admin/issues/:id/replace` แทนที่ไฟล์ของเอกสารเดิมด้วยไฟล์ที่อัปโหลด ลิงก์และการตั้งค่าคงเดิม ผู้อ่านเห็นไฟล์เดิมจนกว่าไฟล์ใหม่จะเสร็จ ฉบับจาก Drive ก็แทนที่ได้ หลังจากนั้นไฟล์ใน Drive จะใช้แทนเฉพาะเมื่อแก้ไขทีหลัง (เมนู ⋮ ของไฟล์)
- `POST /api/admin/issues/:id/reprocess` ประมวลผลใหม่ ถ้าฉบับนั้นมาจากการอัปโหลดจะใช้ไฟล์ชุดเดิมใน R2 และเริ่มทันที ถ้ามาจาก Drive จะทำในรอบดึงไฟล์ถัดไป (เมนู ⋮ ของไฟล์)

## Flow ที่ 4: ผู้อ่าน (ผ่านเว็บแม่)

1. ผู้อ่านอ่านผ่าน iframe `/embed/<slug>` บนเว็บแม่เท่านั้น (`slug` = `YYYY-MM-DD` สำหรับหนังสือพิมพ์รายวัน หรือ code เช่น `magazine-0001`)
2. เว็บแม่เช็กสมาชิกเอง แล้วเซ็น token (JWT HS256) ส่งเข้า iframe ผ่าน postMessage รายละเอียดใน `docs/embed.md`
3. token อ่านได้ฉบับเดียว อายุไม่เกิน 24 ชม. หมดอายุแล้ว iframe ขอใหม่และอ่านต่อหน้าเดิม
4. หน้าอ่านขอ signed URL ของภาพทีละหน้า อายุ 5 นาที ผ่าน `GET /api/issues/:id/pages/:pageNo`
5. หน้าอ่านบนเว็บเรา (`/`, `/issues/...`, `/archive`) ใช้สำหรับ Admin ตรวจงาน ต้อง login ผ่าน OAuth องค์กร

## งานถัดไปตามแผน

1. **P1.11–12** ป้องกันเนื้อหาส่วนที่เหลือ และเข้ารหัสภาพ
2. **P2.9** บันทึกค่า Default ของ Flipbook จากแผงออกแบบลง backend
3. **P1.14** หน้าดู Audit log ใน Admin
4. Deploy ขึ้น Cloud Run แล้วทำ **P1.15** Load test / Security test และ **P1.16** UAT

## เรื่องที่ต้องตั้งค่าหรือตัดสินใจก่อนใช้จริง

- ตั้ง CORS ของ R2 ให้รับ PUT, ตั้ง `WORKER_JOB` พร้อมสิทธิ์ `run.jobs.runWithOverrides` และตั้ง Lifecycle ลบไฟล์ใน `uploads/staging/`
- Network Access ของ Atlas ยังเปิด `0.0.0.0/0` อยู่ ต้องปิดก่อนขึ้นระบบจริง
- Free tier: R2 10GB จะเต็มในราว 6 เดือน ควรคุยงบ infra กับลูกค้า
- ยังต้องขอ credential OAuth จากองค์กร และขอ PDF ตัวอย่าง 3–5 ฉบับ
- เว็บแม่: ต้องได้โดเมน (CSP `frame-ancestors` + `VITE_EMBED_ORIGINS`) และตกลง `EMBED_TOKEN_SECRET` ร่วมกัน
