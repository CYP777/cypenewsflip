// เว็บแม่จำลองสำหรับทดสอบหน้า /embed (ทำตาม docs/embed.md) — ใช้ตอน dev เท่านั้น
// เว็บจริงต้องเช็กว่าผู้อ่านเป็นสมาชิกก่อนเซ็น token; ตัวนี้เซ็นให้ทุกคำขอ
//
//   node --env-file=backend/.env examples/embed-host/server.mjs
//   เปิด http://localhost:5176
//
// frontend ต้อง build/run ด้วย VITE_EMBED_ORIGINS=http://localhost:5176
// env: EMBED_TOKEN_SECRET (เดียวกับ backend), FLIPBOOK_URL (ค่าเริ่ม http://localhost:5173), HOST_PORT (5176)
import crypto from "node:crypto";
import { readFile } from "node:fs/promises";
import http from "node:http";

const SECRET = process.env.EMBED_TOKEN_SECRET;
const FLIPBOOK_URL = process.env.FLIPBOOK_URL || "http://localhost:5173";
const PORT = Number(process.env.HOST_PORT || 5176);
if (!SECRET || SECRET.length < 32) {
  console.error("EMBED_TOKEN_SECRET (>= 32 chars) is required, e.g. node --env-file=backend/.env ...");
  process.exit(1);
}

const b64 = (v) => Buffer.from(v).toString("base64url");
function sign(claims) {
  const h = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const p = b64(JSON.stringify(claims));
  return `${h}.${p}.${crypto.createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url")}`;
}

const page = (await readFile(new URL("./index.html", import.meta.url), "utf8")).replaceAll(
  "__FLIPBOOK_URL__",
  JSON.stringify(FLIPBOOK_URL).slice(1, -1),
);

http
  .createServer((req, res) => {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    // GET /token?doc=<slug>&name=<ลายน้ำ>&ttl=<วินาที>&wm=hidden|visible|none
    if (url.pathname === "/token") {
      const doc = url.searchParams.get("doc");
      const ttl = Math.min(Math.max(Number(url.searchParams.get("ttl")) || 900, 1), 24 * 60 * 60);
      if (!doc) return res.writeHead(400).end("doc required");
      const token = sign({
        doc,
        sub: "demo-reader",
        name: url.searchParams.get("name") || undefined,
        wm: url.searchParams.get("wm") || undefined,
        exp: Math.floor(Date.now() / 1000) + ttl,
      });
      return res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" }).end(token);
    }
    if (url.pathname === "/") return res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(page);
    res.writeHead(404).end();
  })
  .listen(PORT, "127.0.0.1", () => console.log(`embed host: http://localhost:${PORT} -> ${FLIPBOOK_URL}`));
