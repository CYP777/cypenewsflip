import sharp from "sharp";

// ดึงลายน้ำ "hidden" กลับจากภาพแคปหน้าจอ โดยเทียบกับภาพหน้าต้นฉบับ
//   1) locate/refine  หาว่าหน้านั้นอยู่ตรงไหนของภาพแคปและย่อเท่าไร
//   2) residual       ลบต้นฉบับออก เหลือลายน้ำกับสัญญาณรบกวน
//   3) fold           ลายน้ำซ้ำหลายสำเนาในหน้าเดียว ซ้อนทุกสำเนาทับกันให้อ่านออก
// ระยะห่างแถว มุม และความจาง ต้องตรงกับ drawWatermark ใน frontend/src/components/Flipbook.jsx
const ANGLE = -Math.PI / 6;
const ROW_STEP = 1 / 7; // ของความกว้างหน้า
const GAP = 1 / 6; // ช่องว่างระหว่างข้อความ ของความกว้างหน้า
const FONT = 1 / 28;
const ALPHA = 0.02;

// ---------- ภาพขาวดำ { data, w, h } ----------

export async function loadGray(input, width, height) {
  let img = sharp(input).flatten({ background: "#fff" }).toColourspace("srgb");
  if (width) img = img.resize(width, height, { fit: "fill" });
  const { data, info } = await img.removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = new Float32Array(info.width * info.height);
  const c = info.channels;
  for (let i = 0; i < out.length; i++)
    out[i] = c < 3 ? data[i * c] : 0.299 * data[i * c] + 0.587 * data[i * c + 1] + 0.114 * data[i * c + 2];
  return { data: out, w: info.width, h: info.height };
}

// เบลอแบบกล่อง 3 รอบ (ใกล้เคียง Gaussian)
function blur({ data, w, h }, sigma) {
  const r = Math.max(1, Math.round(sigma));
  let src = Float32Array.from(data);
  let dst = new Float32Array(src.length);
  const pass = (n, lines, step, lineStep) => {
    for (let l = 0; l < lines; l++) {
      const o = l * lineStep;
      let sum = 0;
      let count = 0;
      for (let i = 0; i < Math.min(r, n); i++, count++) sum += src[o + i * step];
      for (let i = 0; i < n; i++) {
        if (i + r < n) (sum += src[o + (i + r) * step]), count++;
        if (i - r - 1 >= 0) (sum -= src[o + (i - r - 1) * step]), count--;
        dst[o + i * step] = sum / count;
      }
    }
    [src, dst] = [dst, src];
  };
  for (let k = 0; k < 3; k++) {
    pass(w, h, 1, w);
    pass(h, w, w, 1);
  }
  return { data: src, w, h };
}

const highpass = (img, sigma) => {
  const low = blur(img, sigma).data;
  return { ...img, data: img.data.map((v, i) => v - low[i]) };
};

// ---------- 1) หาตำแหน่งหน้าในภาพแคป ----------

const N = 256; // ขนาด FFT ของการค้นหาหยาบ
const FIT = 180; // ด้านยาวสุดของภาพที่ใส่ลงไป

const REV = new Uint16Array(N).map((_, i) => {
  let r = 0;
  for (let b = 1, v = i; b < N; b <<= 1, v >>= 1) r = (r << 1) | (v & 1);
  return r;
});
const COS = Float64Array.from({ length: N / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / N));
const SIN = Float64Array.from({ length: N / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / N));

function fftLine(re, im, o, s, sign) {
  for (let i = 0; i < N; i++) {
    const j = REV[i];
    if (j > i) {
      const a = o + i * s;
      const b = o + j * s;
      [re[a], re[b]] = [re[b], re[a]];
      [im[a], im[b]] = [im[b], im[a]];
    }
  }
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >> 1;
    const step = N / len;
    for (let i = 0; i < N; i += len)
      for (let k = 0; k < half; k++) {
        const c = COS[k * step];
        const d = sign * SIN[k * step];
        const a = o + (i + k) * s;
        const b = a + half * s;
        const xr = re[b] * c - im[b] * d;
        const xi = re[b] * d + im[b] * c;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
  }
}
function fft({ re, im }, sign) {
  for (let y = 0; y < N; y++) fftLine(re, im, y * N, 1, sign);
  for (let x = 0; x < N; x++) fftLine(re, im, x, N, sign);
}
const spectrum = (img, fn) => {
  const f = { re: new Float64Array(N * N), im: new Float64Array(N * N) };
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) f.re[y * N + x] = fn(img.data[y * img.w + x]);
  fft(f, -1);
  return f;
};
// ผลคูณซ้อนของ b กับ a ที่เลื่อนไปทุกตำแหน่ง
// คำนวณทีละสองคู่ใน FFT เดียว: ผลเป็นจำนวนจริงทั้งคู่ จึงเก็บคู่แรกใน re และคู่ที่สองใน im
const correlate = (a, b, c, d) => {
  const f = { re: new Float64Array(N * N), im: new Float64Array(N * N) };
  for (let i = 0; i < f.re.length; i++) {
    f.re[i] = (b.re[i] * a.re[i] + b.im[i] * a.im[i] - (d.im[i] * c.re[i] - d.re[i] * c.im[i])) / (N * N);
    f.im[i] = (b.im[i] * a.re[i] - b.re[i] * a.im[i] + d.re[i] * c.re[i] + d.im[i] * c.im[i]) / (N * N);
  }
  fft(f, 1);
  return f;
};
const ZERO = { re: new Float64Array(N * N), im: new Float64Array(N * N) };
const spectra = (img) => {
  const hp = highpass(img, 6);
  const power = hp.data.reduce((s, v) => s + v * v, 0) / hp.data.length;
  return { w: img.w, h: img.h, power, v: spectrum(hp, (v) => v), v2: spectrum(hp, (v) => v * v), one: spectrum(hp, () => 1) };
};

// NCC เฉพาะส่วนที่ซ้อนกัน จึงใช้ได้ทั้งภาพแคปทั้งจอและภาพที่ครอปมาบางส่วน
function bestShift(page, cap) {
  const { re: ab } = correlate(page.v, cap.v, ZERO, ZERO);
  const { re: aa, im: bb } = correlate(page.v2, cap.one, page.one, cap.v2);
  const minOverlap = 0.5 * Math.min(page.w * page.h, cap.w * cap.h);
  let best = { score: -1 };
  for (let dy = 1 - page.h; dy < cap.h; dy++)
    for (let dx = 1 - page.w; dx < cap.w; dx++) {
      const ox = Math.min(cap.w, dx + page.w) - Math.max(0, dx);
      const oy = Math.min(cap.h, dy + page.h) - Math.max(0, dy);
      if (ox * oy < minOverlap) continue;
      const i = ((dy + N) % N) * N + ((dx + N) % N);
      // ส่วนที่ซ้อนกันต้องมีเนื้อหา ไม่ใช่แค่พื้นเรียบกับขอบเมนู
      if (aa[i] < 0.2 * page.power * ox * oy || bb[i] < 0.2 * cap.power * ox * oy) continue;
      const score = ab[i] / Math.sqrt(Math.max(aa[i], 1) * Math.max(bb[i], 1));
      if (score > best.score) best = { score, dx, dy };
    }
  return best;
}

// { score, sx, sy, tx, ty }: จุด (u, v) ของหน้า (0..1) อยู่ที่ (tx + u*sx, ty + v*sy) ในภาพแคป
// cache: Map ที่ใช้ร่วมกันเมื่อเทียบภาพแคปเดียวกับหลายหน้า
export async function locate(pageInput, capInput, cache = new Map()) {
  const [pm, cm] = await Promise.all([sharp(pageInput).metadata(), sharp(capInput).metadata()]);
  // ย่อครั้งเดียวก่อน ที่เหลือย่อจากภาพเล็ก
  const small = (input) => sharp(input).flatten({ background: "#fff" }).resize(800, 800, { fit: "inside" }).png({ compressionLevel: 1 }).toBuffer();
  const [ps, cs] = await Promise.all([small(pageInput), small(capInput)]);
  const pages = new Map();
  const prepared = async (store, input, w, h) => {
    const key = `${w}x${h}`;
    if (!store.has(key)) store.set(key, spectra(await loadGray(input, w, h)));
    return store.get(key);
  };

  let best = { score: -1 };
  // ratio = ความกว้างหน้าเทียบกับความกว้างภาพแคป
  const attempt = async (ratio) => {
    const pageW = cm.width * ratio;
    const pageH = (pageW * pm.height) / pm.width;
    const k = FIT / Math.max(pageW, pageH, cm.width, cm.height);
    const dims = [pageW, pageH, cm.width, cm.height].map((v) => Math.round(v * k));
    if (Math.min(...dims) < 24) return;
    const page = await prepared(pages, ps, dims[0], dims[1]);
    const cap = await prepared(cache, cs, dims[2], dims[3]);
    const s = bestShift(page, cap);
    if (s.score > best.score) best = { score: s.score, sx: pageW, sy: pageH, tx: s.dx / k, ty: s.dy / k };
  };
  for (let ratio = 0.2; ratio < 5; ratio *= 1.035) await attempt(ratio);
  const rough = best.sx / cm.width;
  if (rough) for (const f of [0.975, 0.985, 0.993, 1.007, 1.015, 1.025]) await attempt(rough * f);
  return best;
}

// ---------- ปรับตำแหน่งให้ตรงระดับพิกเซล ----------

function sample({ data, w, h }, x, y) {
  if (x < 0 || y < 0 || x > w - 1 || y > h - 1) return NaN;
  const x0 = Math.min(Math.floor(x), w - 2);
  const y0 = Math.min(Math.floor(y), h - 2);
  const fx = x - x0;
  const fy = y - y0;
  const i = y0 * w + x0;
  return (data[i] * (1 - fx) + data[i + 1] * fx) * (1 - fy) + (data[i + w] * (1 - fx) + data[i + w + 1] * fx) * fy;
}

// วาดหน้าต้นฉบับลงบนกรอบขนาดเดียวกับภาพแคป (นอกหน้า = NaN)
async function render(pageInput, m, cap) {
  const page = await loadGray(pageInput, Math.max(2, Math.round(m.sx)), Math.max(2, Math.round(m.sy)));
  const out = new Float32Array(cap.w * cap.h).fill(NaN);
  const kx = page.w / m.sx;
  const ky = page.h / m.sy;
  for (let y = Math.max(0, Math.floor(m.ty)); y < Math.min(cap.h, m.ty + m.sy); y++)
    for (let x = Math.max(0, Math.floor(m.tx)); x < Math.min(cap.w, m.tx + m.sx); x++)
      out[y * cap.w + x] = sample(page, (x + 0.5 - m.tx) * kx - 0.5, (y + 0.5 - m.ty) * ky - 0.5);
  return { data: out, w: cap.w, h: cap.h };
}

// เลื่อนกี่พิกเซลจึงตรงกัน วัดแยกเป็นช่อง ๆ
function tileShifts(ref, cap, tile, reach) {
  const found = [];
  const step = Math.max(tile, Math.floor(Math.sqrt((cap.w * cap.h) / 300)));
  const score = (x0, y0, dx, dy) => {
    let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
    for (let y = y0; y < y0 + tile; y += 1)
      for (let x = x0; x < x0 + tile; x += 1) {
        const a = ref.data[y * ref.w + x];
        const b = cap.data[(y + dy) * cap.w + x + dx];
        n++, (sa += a), (sb += b), (saa += a * a), (sbb += b * b), (sab += a * b);
      }
    const va = saa - (sa * sa) / n;
    const vb = sbb - (sb * sb) / n;
    return va < 40 * n || vb < 40 * n || Number.isNaN(va) ? 0 : (sab - (sa * sb) / n) / Math.sqrt(va * vb);
  };
  for (let y0 = reach; y0 + tile + reach < cap.h; y0 += step)
    for (let x0 = reach; x0 + tile + reach < cap.w; x0 += step) {
      if (!score(x0, y0, 0, 0)) continue;
      let best = { s: 0 };
      for (let dy = -reach; dy <= reach; dy++)
        for (let dx = -reach; dx <= reach; dx++) {
          const s = score(x0, y0, dx, dy);
          if (s > best.s) best = { s, dx, dy };
        }
      if (best.s < 0.6 || Math.abs(best.dx) === reach || Math.abs(best.dy) === reach) continue;
      const peak = (a, b, c) => (a - 2 * b + c < 0 ? (a - c) / (2 * (a - 2 * b + c)) : 0);
      found.push({
        x: x0 + tile / 2,
        y: y0 + tile / 2,
        dx: best.dx + peak(score(x0, y0, best.dx - 1, best.dy), best.s, score(x0, y0, best.dx + 1, best.dy)),
        dy: best.dy + peak(score(x0, y0, best.dx, best.dy - 1), best.s, score(x0, y0, best.dx, best.dy + 1)),
      });
    }
  return found;
}

// เส้นตรง d = a + b*p แบบตัดค่าที่หลุดกลุ่มออก
function fitLine(points) {
  let use = points;
  let fit = { a: 0, b: 0 };
  for (let k = 0; k < 6 && use.length >= 4; k++) {
    const n = use.length;
    const mp = use.reduce((s, [p]) => s + p, 0) / n;
    const md = use.reduce((s, [, d]) => s + d, 0) / n;
    const spp = use.reduce((s, [p]) => s + (p - mp) ** 2, 0);
    const b = spp > 0 ? use.reduce((s, [p, d]) => s + (p - mp) * (d - md), 0) / spp : 0;
    fit = { a: md - b * mp, b };
    const errors = points.map(([p, d]) => Math.abs(d - fit.a - fit.b * p));
    const limit = Math.max(0.15, 2.5 * errors.toSorted((x, y) => x - y)[Math.floor(errors.length / 2)]);
    use = points.filter((_, i) => errors[i] <= limit);
  }
  return fit;
}

export async function refine(pageInput, capInput, m) {
  const meta = await sharp(capInput).metadata();
  let cur = m;
  for (const [pageWidth, reach, rounds] of [[400, 6, 3], [1000, 4, 2], [Infinity, 4, 3]]) {
    const k = Math.min(1, pageWidth / cur.sx);
    const cap = await loadGray(capInput, Math.round(meta.width * k), Math.round(meta.height * k));
    const kx = cap.w / meta.width;
    const ky = cap.h / meta.height;
    for (let r = 0; r < rounds; r++) {
      const s = { sx: cur.sx * kx, sy: cur.sy * ky, tx: cur.tx * kx, ty: cur.ty * ky };
      const shifts = tileShifts(await render(pageInput, s, cap), cap, 32, reach);
      if (shifts.length < 6) break;
      const fx = fitLine(shifts.map((t) => [t.x, t.dx]));
      const fy = fitLine(shifts.map((t) => [t.y, t.dy]));
      cur = {
        ...cur,
        tx: (s.tx + fx.a + fx.b * s.tx) / kx,
        ty: (s.ty + fy.a + fy.b * s.ty) / ky,
        sx: cur.sx * (1 + fx.b),
        sy: cur.sy * (1 + fy.b),
      };
    }
  }
  return cur;
}

// ---------- 2) ลบต้นฉบับออก ----------

// { data: ส่วนต่าง, weight: ความน่าเชื่อถือ (ขอบตัวหนังสือน้อย พื้นเรียบมาก), ref }
function residual(ref, cap, m) {
  const { w, h } = cap;
  const n = w * h;
  const weight = new Float32Array(n);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      let lo = Infinity, hi = -Infinity;
      for (let dy = -w; dy <= w; dy += w)
        for (let dx = -1; dx <= 1; dx++) {
          const v = ref.data[i + dy + dx];
          // Math.min/max ให้ NaN ถ้ามีจุดนอกหน้าปนอยู่ จุดที่ขอบหน้าจึงไม่ถูกใช้
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
      const g = (hi - lo) / 10;
      if (g >= 0) weight[i] = 1 / (1 + g * g);
    }

  // สีบนจออาจเพี้ยนจากไฟล์ (โปรไฟล์สี/การบีบอัด): เทียบระดับความสว่างจากภาพทั้งหน้า
  const BINS = 65;
  const sum = new Float64Array(BINS);
  const count = new Float64Array(BINS);
  for (let i = 0; i < n; i++) {
    if (!weight[i]) continue;
    const b = ref.data[i] / 4;
    const b0 = Math.min(BINS - 2, Math.floor(b));
    const f = b - b0;
    const d = cap.data[i] - ref.data[i];
    if (Math.abs(d) > 40) continue; // เมนูหรือหน้าต่างที่บังอยู่
    sum[b0] += weight[i] * (1 - f) * d, (count[b0] += weight[i] * (1 - f));
    sum[b0 + 1] += weight[i] * f * d, (count[b0 + 1] += weight[i] * f);
  }
  const tone = sum.map((s, b) => (count[b] > 20 ? s / count[b] : 0));

  const data = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!weight[i]) continue;
    const b = ref.data[i] / 4;
    const b0 = Math.min(BINS - 2, Math.floor(b));
    const d = cap.data[i] - ref.data[i] - (tone[b0] * (1 - b + b0) + tone[b0 + 1] * (b - b0));
    if (Math.abs(d) > 25) {
      weight[i] = 0;
      continue;
    }
    weight[i] /= 1 + (d / 8) ** 2;
    data[i] = d;
  }

  // ตัดเงาสันเล่มและความต่างที่ไล่ช้า ๆ ออก
  const sigma = Math.max(3, m.sx * FONT);
  const num = blur({ data: data.map((v, i) => v * weight[i]), w, h }, sigma).data;
  const den = blur({ data: weight, w, h }, sigma).data;
  for (let i = 0; i < n; i++) data[i] = weight[i] ? data[i] - num[i] / den[i] : 0;
  return { data, weight, ref: ref.data, w, h };
}

// ความต่างเฉลี่ยต่อพิกเซล (ข้ามส่วนที่มีเมนูหรือหน้าต่างบัง)
function mismatch(ref, cap) {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < ref.data.length; i += 3) {
    const d = Math.abs(cap.data[i] - ref.data[i]);
    if (Number.isNaN(d)) continue;
    sum += Math.min(d, 40);
    count++;
  }
  return count ? sum / count : Infinity;
}

// เบราว์เซอร์วาดหน้าลงพิกเซลเต็มเสมอ: ลองปัดเป็นจำนวนเต็ม แล้วใช้แบบที่ต่างจากภาพแคปน้อยที่สุด
async function bestRender(sources, cap, m) {
  const r = Math.round;
  let best = null;
  const attempt = async (source, g) => {
    const ref = await render(source, g, cap);
    const error = mismatch(ref, cap);
    if (!best || error < best.error) best = { ref, error, m: g, source };
  };
  await attempt(sources[0], m);
  for (const dw of [-1, 0, 1])
    for (const dh of [-1, 0, 1]) await attempt(sources[0], { ...m, sx: r(m.sx) + dw, sy: r(m.sy) + dh, tx: r(m.tx), ty: r(m.ty) });
  for (const source of sources.slice(1)) await attempt(source, best.m);
  return best;
}

// ---------- 3) ซ้อนทุกสำเนาของข้อความ ----------

function rows(res, m, unit) {
  const span = Math.hypot(m.sx, m.sy);
  const stepY = m.sx * ROW_STEP;
  const band = Math.ceil((m.sx * FONT * 0.85) / unit); // ครึ่งความสูงของแถบที่เก็บ
  const cos = Math.cos(ANGLE);
  const sin = Math.sin(ANGLE);
  const len = Math.ceil(span / unit);
  const list = [];
  for (let k = 0; -span / 2 + k * stepY < span / 2; k++) {
    const num = new Float32Array(len * (2 * band + 1));
    const den = new Float32Array(num.length);
    let from = len;
    let to = 0;
    for (let b = -band; b <= band; b++)
      for (let i = 0; i < len; i++) {
        const x = -span / 2 + i * unit;
        const y = -span / 2 + k * stepY + b * unit;
        const px = Math.round(m.tx + m.sx / 2 + x * cos - y * sin - 0.5);
        const py = Math.round(m.ty + m.sy / 2 + x * sin + y * cos - 0.5);
        if (px < 0 || py < 0 || px >= res.w || py >= res.h) continue;
        const j = py * res.w + px;
        if (!res.weight[j]) continue;
        // แถวคู่เป็นตัวดำ แถวคี่เป็นตัวขาว
        const gain = k % 2 ? ALPHA * (255 - res.ref[j]) : -ALPHA * res.ref[j];
        const o = (b + band) * len + i;
        from = Math.min(from, i);
        to = Math.max(to, i + 1);
        num[o] = res.weight[j] * res.data[j] * gain;
        den[o] = res.weight[j] * gain * gain;
      }
    // แถวที่มุมภาพอยู่ในหน้าแค่บางช่วง
    if (from < to) list.push({ num, den, from, to, odd: k % 2 });
  }
  return { list, len, height: 2 * band + 1 };
}

// ข้อความหนึ่งช่วง (กว้าง step หน่วย) กึ่งกลางอยู่ที่กลางภาพ
function fold({ list, len, height }, step) {
  const width = Math.ceil(step);
  const num = new Float64Array(width * height);
  const den = new Float64Array(width * height);
  const abs = new Float64Array(width * height);
  let self = 0;
  for (const row of list)
    for (let i = row.from; i < row.to; i++) {
      const u = Math.floor((i + (row.odd ? step / 2 : 0) + step / 2) % step);
      for (let b = 0; b < height; b++) {
        const v = row.num[b * len + i];
        num[b * width + u] += v;
        den[b * width + u] += row.den[b * len + i];
        abs[b * width + u] += Math.abs(v);
        self += v * v;
      }
    }
  // สำเนาต่าง ๆ ตรงกันแค่ไหน (1 = ตรงกันหมด, 0 = ไม่เกี่ยวกัน) นับเฉพาะคู่ต่างสำเนา
  // ส่วน 0.2 * self กันระยะที่แทบไม่มีสำเนาซ้อนกันได้คะแนนสูงโดยบังเอิญ
  let same = -self;
  let all = -self;
  for (let i = 0; i < num.length; i++) (same += num[i] ** 2), (all += abs[i] ** 2);
  return { num, den, width, height, agreement: self > 0 ? same / (all + 0.2 * self) : 0 };
}

// ลบค่าเฉลี่ยของแต่ละเส้นในแถบ ไม่อย่างนั้นข้อความคนละตำแหน่งก็ดูคล้ายกัน เพราะเป็นแถบเข้มเหมือนกัน
function centered({ list, len, height }) {
  const mean = Array.from({ length: height }, (_, b) => {
    let num = 0;
    let den = 0;
    for (const row of list) for (let i = b * len; i < (b + 1) * len; i++) (num += row.num[i]), (den += row.den[i]);
    return den ? num / den : 0;
  });
  return { len, height, list: list.map((row) => ({ ...row, num: row.num.map((v, i) => v - mean[Math.floor(i / len)] * row.den[i]) })) };
}

function findStep(res, m) {
  const unit = Math.max(1, (m.sx * FONT) / 14);
  const strips = centered(rows(res, m, unit));
  const min = (m.sx * (GAP + 0.25)) / unit;
  let best = { agreement: -1 };
  const scores = [];
  const attempt = (step) => {
    const { agreement } = fold(strips, step);
    scores.push({ step, agreement });
    if (agreement > best.agreement) best = { step, agreement };
  };
  for (let step = min; step <= (m.sx * 3) / unit; step++) attempt(step);
  // ระยะสองเท่าของจริงก็ตรงกันเหมือนกัน: ถ้าครึ่งหนึ่งได้คะแนนใกล้เคียงให้ใช้ครึ่งหนึ่ง
  const half = scores.filter((s) => Math.abs(s.step / best.step - 0.5) < 0.05).sort((a, b) => b.agreement - a.agreement)[0];
  if (half && half.agreement > 0.8 * best.agreement) best = half;
  const rough = best.step;
  for (const d of [-0.75, -0.5, -0.25, 0.25, 0.5, 0.75]) attempt(rough + d);
  return { step: best.step * unit, agreement: best.agreement };
}

const toPng = (values, w, h, lo, hi) =>
  sharp(Buffer.from(Uint8Array.from(values, (v) => Math.max(0, Math.min(255, Math.round(((v - lo) / (hi - lo)) * 255))))), {
    raw: { width: w, height: h, channels: 1 },
  });

// sources: ภาพของหน้าเดียวกันทุกขนาดที่ผู้อ่านอาจได้เห็น (read, zoom) ตัวแรกใช้จัดตำแหน่ง
// คืน { text, diff } เป็น PNG: text = ข้อความลายน้ำหนึ่งบรรทัด, diff = ส่วนต่างทั้งภาพ
// agreement (0–1): ข้อความที่ซ้ำในหน้าตรงกันแค่ไหน ต่ำ = ไม่น่ามีลายน้ำหรือภาพเสียหายมาก
export async function reveal(sources, capInput, located) {
  const placed = await refine(sources[0], capInput, located ?? (await locate(sources[0], capInput)));
  const cap = await loadGray(capInput);
  const { ref, m, error } = await bestRender(sources, cap, placed);
  const res = residual(ref, cap, m);

  const { step, agreement } = findStep(res, m);
  const unit = Math.max(0.5, (m.sx * FONT) / 40);
  const f = fold(rows(res, m, unit), step / unit);
  // เฉลี่ยกับพิกเซลข้างเคียงตามน้ำหนัก
  const smooth = Math.max(1, Math.round((m.sx * FONT) / unit / 28));
  const bn = blur({ data: f.num, w: f.width, h: f.height }, smooth).data;
  const bd = blur({ data: f.den, w: f.width, h: f.height }, smooth).data;
  // ได้ค่าความทึบของข้อความ (0 = ไม่มี, 1 = เต็ม) จุดที่ข้อมูลน้อยถูกดึงเข้าหา 0 จึงไม่กลายเป็นจุดดำ
  const typical = Float32Array.from(bd).sort()[bd.length >> 1];
  const line = bn.map((v, i) => v / (bd[i] + 0.3 * typical + 1e-6));
  const height = 120;

  return {
    agreement,
    error,
    placement: m,
    text: await toPng(line, f.width, f.height, 0.7, 0)
      .resize({ width: Math.round((f.width * height) / f.height), height, kernel: "cubic" })
      .png()
      .toBuffer(),
    diff: await toPng(res.data.map((v, i) => v * Math.min(1, res.weight[i] * 2)), res.w, res.h, -7, 7).png().toBuffer(),
  };
}
