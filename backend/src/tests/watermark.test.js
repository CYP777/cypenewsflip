import assert from "node:assert/strict";
import sharp from "sharp";
import { locate, reveal } from "../watermark.js";

// หน้าหนังสือพิมพ์จำลอง: คอลัมน์ "ตัวหนังสือ" กับรูป สุ่มแบบคงที่
let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const W = 1200;
const H = 1670;
let shapes = "";
for (let col = 0; col < 4; col++)
  for (let y = 60; y < H - 60; ) {
    const x = 40 + col * 285;
    if (rand() < 0.04) {
      shapes += `<rect x="${x}" y="${y}" width="260" height="150" fill="hsl(${Math.floor(rand() * 360)},40%,${30 + Math.floor(rand() * 40)}%)"/>`;
      y += 170;
      continue;
    }
    for (let w = x; w < x + 240; ) {
      const len = 8 + rand() * 40;
      shapes += `<rect x="${w.toFixed(1)}" y="${y}" width="${len.toFixed(1)}" height="7" fill="#222"/>`;
      w += len + 6;
    }
    y += rand() < 0.1 ? 34 : 15;
  }
const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`);
const page = await sharp(svg(W, H, `<rect width="100%" height="100%" fill="#fff"/>${shapes}`)).png().toBuffer();

// ลายน้ำแบบเดียวกับ drawWatermark ใน frontend/src/components/Flipbook.jsx
const w = 700;
const h = Math.round((w * H) / W);
const STEP = w * 1.1; // ความกว้างข้อความ + ช่องว่าง
function marks() {
  const span = Math.hypot(w, h);
  let out = "";
  for (let y = -span / 2, row = 0; y < span / 2; y += w / 7, row++)
    for (let x = -span / 2 - (row % 2 ? STEP / 2 : 0); x < span / 2; x += STEP)
      out += `<text x="${x}" y="${y + w / 80}" text-anchor="middle" textLength="${STEP - w / 6}" fill="${row % 2 ? "#fff" : "#000"}" fill-opacity="0.02">reader-42@example.com · 2026-12-17 · 10:58:07</text>`;
  return svg(w, h, `<g transform="translate(${w / 2} ${h / 2}) rotate(-30)" font-size="${w / 28}" font-weight="600" font-family="sans-serif">${out}</g>`);
}

// แคปทั้งจอ หน้าอยู่กลางพื้นสีของเว็บ
async function capture(watermarked) {
  const shown = await sharp(page).resize(w, h).composite(watermarked ? [{ input: marks() }] : []).png().toBuffer();
  return sharp({ create: { width: 1000, height: 1080, channels: 3, background: "#a9e3c6" } })
    .composite([{ input: shown, left: 170, top: 50 }])
    .jpeg({ quality: 90 })
    .toBuffer();
}

const leaked = await capture(true);
const found = await locate(page, leaked);
assert.ok(found.score > 0.8, `locate ${found.score}`);

const marked = await reveal([page], leaked, found);
for (const [k, v] of Object.entries({ tx: 170, ty: 50, sx: w, sy: h }))
  assert.ok(Math.abs(marked.placement[k] - v) < 1, `${k} ${marked.placement[k]}`);
assert.ok(marked.agreement > 0.1, `marked ${marked.agreement}`);
// มีตัวหนังสือเข้มในบรรทัดที่ดึงได้
assert.ok((await sharp(marked.text).stats()).channels[0].min < 80);

// ภาพที่ไม่มีลายน้ำต้องไม่ดูเหมือนมีข้อความ
const clean = await reveal([page], await capture(false), found);
assert.ok(clean.agreement < 0.04, `clean ${clean.agreement}`);
assert.ok((await sharp(clean.text).stats()).channels[0].mean > 245);

console.log("watermark: all tests passed");
