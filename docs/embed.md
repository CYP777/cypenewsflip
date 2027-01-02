# ฝัง Flipbook บนเว็บไซต์ (สำหรับทีมเว็บที่ฝัง)

ผู้อ่านอ่าน Flipbook ผ่าน iframe บนเว็บของคุณเท่านั้น เว็บของคุณเป็นผู้ตัดสินว่าใครอ่านได้
โดยเซ็น token ส่งให้ iframe ระบบ Flipbook ตรวจแค่ลายเซ็น

## 1. ฝัง iframe

คัดลอกโค้ดจากแผง "แชร์" ในหน้าสร้าง Flipbook หรือเขียนเอง:

```html
<iframe id="flipbook" src="https://<โดเมน flipbook>/embed/<slug>" width="100%" height="600" style="border:0" allow="clipboard-write; web-share" allowfullscreen></iframe>
```

`allow` ทำให้ปุ่มแชร์คัดลอกลิงก์และเปิดเมนูแชร์ของมือถือจากใน iframe ได้

เติม `?bg=transparent` ท้าย `src` ถ้าต้องการให้เห็นพื้นหลังของเว็บคุณรอบเล่ม (หน้าของคุณต้องไม่ใช้ `color-scheme` แบบมืด)
ตอนเต็มจอหน้าเว็บคุณไม่ได้อยู่ข้างหลังแล้ว ให้ใส่พื้นหลังที่ iframe เอง ไม่อย่างนั้นจะเป็นสีดำ: `#flipbook:fullscreen { background: ... }`

`slug` คือวันที่สำหรับหนังสือพิมพ์รายวัน (`2026-12-17`) หรือ code ของเอกสารอื่น (`magazine-0001`)

## 2. เซ็น token (ฝั่งเซิร์ฟเวอร์ของคุณเท่านั้น)

JWT แบบ HS256 เซ็นด้วย secret เดียวกับ `EMBED_TOKEN_SECRET` ของ backend Flipbook (อย่างน้อย 32 ตัวอักษร ห้ามส่ง secret ไปที่ browser)

| claim | ต้องมี | ความหมาย |
| --- | --- | --- |
| `doc` | ✓ | slug ของเอกสารที่อนุญาตให้อ่าน (token หนึ่งอ่านได้เอกสารเดียว) |
| `sub` | ✓ | รหัสผู้อ่านในระบบของคุณ |
| `exp` | ✓ | เวลาหมดอายุ (วินาที unix) ไม่เกิน 24 ชั่วโมงจากตอนนี้ แนะนำ 10–30 นาที |
| `name` | | ข้อความลายน้ำบนหน้า (ไม่ใส่ = ใช้ `sub`) |
| `wm` | | ลายน้ำ: `hidden` (ค่าเริ่ม) \| `visible` \| `none` |

### ลายน้ำ

- `hidden` (ค่าเริ่ม): ข้อความจางราว 2% ผู้อ่านมองไม่เห็นและไม่รบกวนการอ่าน แต่ถ้ามีคนแคปหน้าจอไปเผยแพร่
  เปิดภาพนั้นในโปรแกรมแต่งภาพแล้วเร่ง Levels/Curves (หรือ contrast) แรง ๆ จะเห็นข้อความ `name · วันที่ฉบับ · เวลาที่เปิด` ไว้สืบย้อน
  ใช้ได้กับภาพแคปที่ไม่ถูกบีบอัดหนักหรือย่อขนาดมาก
- `visible`: เห็นชัดบนหน้า กันการแคปได้ดีกว่าแต่บังการอ่าน
- `none`: ไม่ใส่ลายน้ำ

ตัวอย่าง Node.js (`jsonwebtoken`):

```js
const token = jwt.sign({ doc: "2026-12-17", sub: member.id, name: member.email }, process.env.EMBED_TOKEN_SECRET, {
  algorithm: "HS256",
  expiresIn: "15m",
});
```

### เอกสารที่มีรหัสผ่าน

ถ้า Admin ตั้งการมองเห็นเป็น "เข้ารหัส" ผู้อ่านที่มี token ถูกต้องแล้วต้องใส่รหัสผ่านใน iframe อีกชั้น เว็บของคุณไม่ต้องทำอะไรเพิ่ม
แต่ `sub` ต้องคงเดิมต่อผู้อ่านหนึ่งคน ไม่อย่างนั้นต้องใส่รหัสใหม่ทุกครั้งที่ได้ token ใหม่

## 3. ส่ง token ให้ iframe ด้วย postMessage

ข้อความจาก iframe:

| type | เมื่อไหร่ | ต้องทำ |
| --- | --- | --- |
| `flipbook:ready` | iframe โหลดเสร็จ | ส่ง token |
| `flipbook:loaded` | เล่มขึ้นแล้ว (หรือขึ้นข้อความผิดพลาด/ช่องใส่รหัสผ่าน) อาจส่งซ้ำ | ไม่บังคับ: ซ่อนจอโหลดของเว็บคุณ |
| `flipbook:token_expired` | token หมดอายุหรือใช้ไม่ได้ | ขอ token ใหม่จากเซิร์ฟเวอร์แล้วส่ง ภายใน 15 วินาที (ผู้อ่านอ่านต่อจากหน้าเดิมได้) |

```js
const FLIPBOOK_ORIGIN = "https://<โดเมน flipbook>";
addEventListener("message", async (e) => {
  if (e.origin !== FLIPBOOK_ORIGIN) return;
  if (e.data?.type === "flipbook:ready" || e.data?.type === "flipbook:token_expired") {
    const token = await fetch("/api/flipbook-token?doc=2026-12-17").then((r) => r.text()); // endpoint ของคุณเอง
    e.source.postMessage({ type: "flipbook:token", token, shareUrl: location.href }, FLIPBOOK_ORIGIN);
  }
});
```

`shareUrl` (ไม่บังคับ): ลิงก์หน้าอ่านเอกสารนี้ในเว็บของคุณ ใช้กับปุ่มแชร์ใน Flipbook ต้องเป็น URL เต็มใน origin เดียวกับหน้าที่ฝัง ส่งทุกครั้งพร้อม token
ถ้าไม่ส่ง ปุ่มแชร์จะกดไม่ได้

## 4. ขอรายการเอกสาร (ไม่บังคับ ฝั่งเซิร์ฟเวอร์ของคุณเท่านั้น)

`GET https://<โดเมน API flipbook>/api/issues/catalog?month=2026-12&category=...&limit=100` (ทุกตัวกรองไม่บังคับ) เรียงใหม่สุดก่อน

ส่ง `Authorization: Bearer <token>` เป็น JWT แบบเดียวกับข้อ 2 แต่มีแค่ `scope: "catalog"` กับ `exp`
token นี้เปิดอ่านหน้าเอกสารไม่ได้ และห้ามส่งไปที่ browser

```json
[{ "slug": "2026-12-17", "issueDate": "2026-12-17", "issueTitle": null, "category": null, "pageCount": 16, "coverThumbUrl": "https://..." }]
```

`coverThumbUrl` (กว้าง 300px) หมดอายุใน 5 นาที อย่าเก็บไว้ใช้ซ้ำ

ปกที่คมกว่า: `GET https://<โดเมน API flipbook>/api/issues/<slug>/cover?size=large` ใช้ token เดียวกัน คืนภาพ WebP กว้างไม่เกิน 2400px (`large` ค่าเริ่มต้น) หรือ 640px (`small` สำหรับรายการ)
เซิร์ฟเวอร์ของคุณต้องส่งภาพต่อให้ผู้อ่านที่มีสิทธิ์เอง เอกสารที่มีรหัสผ่านจะได้ 404 ให้ใช้ `coverThumbUrl` แทน

## ฝั่ง Flipbook ต้องตั้งค่า

- เว็บคุณต้องเป็น HTTPS (หรือ `localhost` ตอนพัฒนา) ไม่อย่างนั้นเบราว์เซอร์ไม่ให้ iframe ถอดรหัสภาพหน้า
- `VITE_EMBED_ORIGINS` (frontend, ตอน build): origin ของเว็บคุณ เช่น `https://www.example.com` (คั่นหลายเว็บด้วย `,`)
- `EMBED_TOKEN_SECRET` (backend)

## ทดสอบด้วยเว็บแม่จำลอง

`examples/embed-host` เป็นเว็บแม่จำลองที่ทำตามเอกสารนี้ (เซ็น token ให้ทุกคำขอ ใช้ตอน dev เท่านั้น)

1. ตั้ง `VITE_EMBED_ORIGINS=http://localhost:5176` ใน `frontend/.env` แล้วรัน frontend ใหม่
2. รัน `node --env-file=backend/.env examples/embed-host/server.mjs` (ใช้ `EMBED_TOKEN_SECRET` เดียวกับ backend)
3. เปิด http://localhost:5176

ในหน้านั้นเปลี่ยน slug, ลายน้ำ, อายุ token, ให้ token อ่านเอกสารอื่น หรือไม่ส่ง token ได้ และดูข้อความ postMessage ที่กล่องด้านล่าง
