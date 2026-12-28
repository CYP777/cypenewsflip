import { useCallback, useEffect, useRef, useState } from "react";
import { putFile, requestUploadUrl } from "@/api";
import { inspectPdf } from "@/lib/pdfInfo";

export const MAX_TOTAL_SIZE = 100 * 1024 * 1024;
export const MAX_FILES = 50;
export const MAX_PAGES = 200;
const TYPE_BY_EXT = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};
export const typeOf = (name) =>
  TYPE_BY_EXT[/\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase()];

// เรียงชื่อแบบตัวเลข: p2 มาก่อน p10
export const collator = new Intl.Collator("th", {
  numeric: true,
  sensitivity: "base",
});
const byName = (a, b) => collator.compare(a.file.name, b.file.name);

export const formatSize = (bytes) => `${(bytes / 1024 / 1024).toFixed(2)}MB`;

const ERRORS = {
  too_large: "ไฟล์รวมกันใหญ่เกิน 100MB",
  too_many_files: `รวมได้ไม่เกิน ${MAX_FILES} ไฟล์ต่อฉบับ`,
  invalid_file: "มีไฟล์ที่ไม่รองรับ (รับเฉพาะ PDF และรูปภาพ JPG, PNG, WebP)",
  invalid_publish_at: "เวลาเผยแพร่ไม่ถูกต้อง",
  invalid_settings: "ตำแหน่งแถบเครื่องมือไม่ถูกต้อง",
  file_missing: "มีไฟล์ที่ยังขึ้นที่เก็บไม่ครบ ลองลบแล้วอัปโหลดไฟล์นั้นใหม่",
  put_failed: "อัปโหลดไม่สำเร็จ ตรวจการเชื่อมต่อแล้วลองใหม่",
  upload_in_progress: "ไฟล์นี้กำลังประมวลผล กรุณาลองใหม่เมื่อเสร็จแล้ว",
  not_found: "ไม่พบไฟล์นี้แล้ว",
  forbidden: "บัญชีนี้ไม่มีสิทธิ์อัปโหลด",
};
export const errorText = (e, fallback) => ERRORS[e?.message] ?? fallback;

let nextId = 0;

// ---------- คิวอัปโหลด: ไฟล์ขึ้น R2 ทันทีทีละไฟล์ตั้งแต่ตอนเพิ่ม ----------
// สถานะไฟล์: queued -> uploading -> done | failed
export function useUploadQueue() {
  const [items, setItems] = useState([]);
  // สำเนาล่าสุดไว้ให้ pump อ่านได้ทันที (ไม่ต้องรอ render)
  const ref = useRef([]);
  const controllers = useRef(new Map());
  const running = useRef(false);

  const update = useCallback((fn) => {
    ref.current = fn(ref.current);
    setItems(ref.current);
  }, []);
  const patch = useCallback(
    (id, p) =>
      update((list) => list.map((it) => (it.id === id ? { ...it, ...p } : it))),
    [update],
  );

  const uploadOne = useCallback(
    async (it) => {
      const ctrl = new AbortController();
      controllers.current.set(it.id, ctrl);
      patch(it.id, { status: "uploading", progress: 0, error: null });
      try {
        const { key, putUrl } = await requestUploadUrl({
          name: it.file.name,
          size: it.file.size,
          type: it.type,
        });
        await putFile(putUrl, it.file, it.type, {
          signal: ctrl.signal,
          onProgress: (progress) => patch(it.id, { progress }),
        });
        patch(it.id, { status: "done", progress: 1, key });
      } catch (e) {
        if (e.name !== "AbortError")
          patch(it.id, {
            status: "failed",
            error: errorText(e, "อัปโหลดไม่สำเร็จ"),
          });
      } finally {
        controllers.current.delete(it.id);
      }
    },
    [patch],
  );

  // อัปทีละไฟล์ตามลำดับจนไม่มีไฟล์รอคิว (ไม่ยิงพร้อมกันหลายสิบไฟล์บนเน็ตมือถือ)
  const pump = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      for (let it; (it = ref.current.find((x) => x.status === "queued"));)
        await uploadOne(it);
    } finally {
      running.current = false;
    }
  }, [uploadOne]);

  const add = useCallback(
    (files) => {
      const added = files.map((file) => {
        const type = typeOf(file.name);
        const isPdf = type === "application/pdf";
        return {
          id: nextId++,
          file,
          type,
          preview: isPdf ? null : URL.createObjectURL(file),
          pages: isPdf ? null : 1,
          status: "queued",
          progress: 0,
          key: null,
          error: null,
          invalid: false,
        };
      });
      update((list) => [...list, ...added]);
      pump();

      // อ่านจำนวนหน้า + ภาพย่อของ PDF คู่ขนานกับการอัปโหลด; อ่านไม่ได้ = ไฟล์ใช้ไม่ได้ ยกเลิกการอัปโหลด
      for (const it of added.filter((x) => x.type === "application/pdf")) {
        inspectPdf(it.file)
          .then(({ pages, thumb }) => {
            if (!ref.current.some((x) => x.id === it.id))
              return thumb && URL.revokeObjectURL(thumb);
            patch(it.id, { pages, preview: thumb });
          })
          .catch((e) => {
            controllers.current.get(it.id)?.abort();
            patch(it.id, { status: "failed", invalid: true, error: e.message });
          });
      }
    },
    [update, patch, pump],
  );

  const remove = useCallback(
    (id) => {
      controllers.current.get(id)?.abort();
      const it = ref.current.find((x) => x.id === id);
      if (it?.preview) URL.revokeObjectURL(it.preview);
      update((list) => list.filter((x) => x.id !== id));
    },
    [update],
  );

  const retry = useCallback(
    (id) => {
      patch(id, { status: "queued", progress: 0, error: null });
      pump();
    },
    [patch, pump],
  );

  const move = useCallback(
    (from, to) =>
      update((list) => {
        if (to < 0 || to >= list.length || from === to) return list;
        const next = [...list];
        next.splice(to, 0, next.splice(from, 1)[0]);
        return next;
      }),
    [update],
  );

  const sortByName = useCallback(
    () => update((list) => [...list].sort(byName)),
    [update],
  );

  // ออกจากหน้า: ยกเลิกที่ค้างและคืน object URL
  useEffect(
    () => () => {
      controllers.current.forEach((c) => c.abort());
      ref.current.forEach(
        (it) => it.preview && URL.revokeObjectURL(it.preview),
      );
    },
    [],
  );

  const uploading = items.some(
    (it) => it.status === "queued" || it.status === "uploading",
  );
  const totalPages = items.reduce((n, it) => n + (it.pages ?? 0), 0);

  // เตือนก่อนปิดหน้าระหว่างอัปโหลด
  useEffect(() => {
    if (!uploading) return;
    const onBeforeUnload = (e) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [uploading]);

  // เหตุที่ยังกดรวมไม่ได้ (แสดงใต้ปุ่ม)
  const blocker = !items.length
    ? "เพิ่มไฟล์อย่างน้อย 1 ไฟล์"
    : items.some((it) => it.status === "failed")
      ? "มีไฟล์ที่อัปโหลดไม่สำเร็จ ลองใหม่หรือลบออกก่อน"
      : uploading
        ? `รออัปโหลดอีก ${items.filter((it) => it.status !== "done").length} ไฟล์`
        : items.some((it) => it.pages === null)
          ? "กำลังอ่านจำนวนหน้าของไฟล์ PDF…"
          : totalPages > MAX_PAGES
            ? `จำนวนหน้ารวม ${totalPages} หน้า เกิน ${MAX_PAGES} หน้า`
              : null;

  // รายการที่ส่งให้ API รวม (ใช้ได้เมื่อ blocker เป็น null)
  const files = items.map((it) => ({
    key: it.key,
    name: it.file.name,
    size: it.file.size,
    type: it.type,
  }));

  return { items, files, totalPages, blocker, add, remove, retry, move, sortByName };
}
