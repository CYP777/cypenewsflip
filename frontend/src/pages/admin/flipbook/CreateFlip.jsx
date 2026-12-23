import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Laptop,
  Loader2,
  Menu,
  RotateCw,
  Smartphone,
  Tablet,
  Trash2,
} from "lucide-react";
import EditorSidebar from "@/components/admin/EditorSidebar";
import { SECTIONS } from "@/components/admin/sections";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/reui/alert";
import { FileType, getFileType } from "@/components/reui/file-type";
import { mergeUpload, putFile, requestUploadUrl } from "@/api";
import { currentMonth } from "@/lib/date";
import { inspectPdf } from "@/lib/pdfInfo";
import { cn } from "@/lib/utils";
import DesignPanel from "./design/DesignPanel";
import { DEFAULT_DESIGN } from "./design/sections";
import MonetizePanel from "./monetize/MonetizePanel";
import { useBanners } from "./monetize/MonetizeSections";
import SharePanel from "./share/SharePanel";
import ThemePanel from "./theme/ThemePanel";
import VisionPanel from "./vision/VisionPanel";

// ตรงกับที่ backend รับ (routes/admin.js) และ worker (จำนวนหน้ารวมไม่เกิน 200)
const MAX_TOTAL_SIZE = 100 * 1024 * 1024;
const MAX_FILES = 50;
const MAX_PAGES = 200;
const ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp";
const TYPE_BY_EXT = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};
const typeOf = (name) =>
  TYPE_BY_EXT[/\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase()];

// เรียงชื่อแบบตัวเลข: p2 มาก่อน p10
const collator = new Intl.Collator("th", {
  numeric: true,
  sensitivity: "base",
});
const byName = (a, b) => collator.compare(a.file.name, b.file.name);

// TODO: ดึงหมวดหมู่จาก backend เมื่อมี API
const CATEGORIES = ["หนังสือพิมพ์รายวัน", "นิตยสาร", "ฉบับพิเศษ"];
// value null = ยังไม่เลือก (แสดงเป็นข้อความ placeholder)
const CATEGORY_ITEMS = [
  { label: "เลือกหมวดหมู่", value: null },
  ...CATEGORIES.map((c) => ({ label: c, value: c })),
];

const DEVICES = [
  { id: "mobile", label: "มือถือ", icon: Smartphone, width: "max-w-sm" },
  { id: "tablet", label: "แท็บเล็ต", icon: Tablet, width: "max-w-2xl" },
  { id: "desktop", label: "คอมพิวเตอร์", icon: Laptop, width: "max-w-none" },
];

const fieldClass =
  "border-brand/25 focus-visible:border-brand focus-visible:ring-brand/20";

const formatSize = (bytes) => `${(bytes / 1024 / 1024).toFixed(2)}MB`;

const ERRORS = {
  too_large: "ไฟล์รวมกันใหญ่เกิน 100MB",
  too_many_files: `รวมได้ไม่เกิน ${MAX_FILES} ไฟล์ต่อฉบับ`,
  invalid_file: "มีไฟล์ที่ไม่รองรับ (รับเฉพาะ PDF และรูปภาพ JPG, PNG, WebP)",
  invalid_title: "ชื่อหนังสือต้องไม่ว่างและยาวไม่เกิน 200 ตัวอักษร",
  invalid_category: "เลือกหมวดหมู่",
  invalid_publish_at: "เวลาเผยแพร่ไม่ถูกต้อง",
  file_missing: "มีไฟล์ที่ยังขึ้นที่เก็บไม่ครบ ลองลบแล้วอัปโหลดไฟล์นั้นใหม่",
  put_failed: "อัปโหลดไม่สำเร็จ ตรวจการเชื่อมต่อแล้วลองใหม่",
  forbidden: "บัญชีนี้ไม่มีสิทธิ์อัปโหลด",
};
const errorText = (e, fallback) => ERRORS[e?.message] ?? fallback;

let nextId = 0;

// ---------- คิวอัปโหลด: ไฟล์ขึ้น R2 ทันทีทีละไฟล์ตั้งแต่ตอนเพิ่ม ----------
// สถานะไฟล์: queued -> uploading -> done | failed
function useUploadQueue() {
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

  return { items, add, remove, retry, move, sortByName };
}

export default function CreateFlip() {
  const navigate = useNavigate();
  const [section, setSection] = useState("info");
  const [panelOpen, setPanelOpen] = useState(true);
  const [device, setDevice] = useState("mobile");
  const [form, setForm] = useState({
    title: "",
    description: "",
    keywords: "",
    category: "",
  });
  const [design, setDesign] = useState(DEFAULT_DESIGN);
  const [vision, setVision] = useState({
    access: "open",
    searchIndex: "approve_permission",
  });
  const setVisionField = (field, next) =>
    setVision((prev) => ({ ...prev, [field]: next }));
  const queue = useUploadQueue();
  const banners = useBanners();
  const [merging, setMerging] = useState(false);
  const [mergeError, setMergeError] = useState("");

  const setField = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const set = (key) => (e) => setField(key, e.target.value);
  const setDesignField = (key, value) =>
    setDesign((d) => ({ ...d, [key]: value }));
  const sectionLabel =
    SECTIONS.flatMap((s) => [s, ...(s.children ?? [])]).find(
      (s) => s.id === section,
    )?.label ?? "";

  const { items } = queue;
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
            : !form.title.trim()
              ? "ใส่ชื่อหนังสือในแผงข้อมูลหนังสือ"
              : !form.category
                ? "เลือกหมวดหมู่ในแผงข้อมูลหนังสือ"
                : null;

  const merge = async () => {
    if (blocker || merging) return;
    setMergeError("");
    setMerging(true);
    try {
      // สร้างเป็นเอกสารใหม่เสมอ วันที่ของเอกสาร = วันที่อัปโหลด (backend กำหนด)
      await mergeUpload({
        issueTitle: form.title.trim(),
        category: form.category,
        files: items.map((it) => ({
          key: it.key,
          name: it.file.name,
          size: it.file.size,
          type: it.type,
        })),
      });
      navigate(`/admin?month=${currentMonth()}`);
    } catch (e) {
      setMergeError(errorText(e, "รวมไฟล์ไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setMerging(false);
    }
  };

  return (
    <div className="flex h-dvh gap-5 bg-background p-4">
      <EditorSidebar active={section} onSelect={setSection} />

      <div className="flex min-w-0 flex-1 flex-col gap-6">
        <DeviceToggle value={device} onChange={setDevice} />

        <div className="flex min-h-0 flex-1 gap-5">
          {panelOpen && (
            <section className="w-80 shrink-0 overflow-y-auto rounded-2xl border border-brand/40 p-6">
              <h1 className="mb-5 text-xl font-medium">{sectionLabel}</h1>
              {section === "info" ? (
                <BookInfoForm
                  form={form}
                  set={set}
                  setField={setField}
                  disabled={merging}
                />
              ) : section === "design" ? (
                <DesignPanel
                  design={design}
                  setDesignField={setDesignField}
                  disabled={merging}
                />
              ) : section === "theme" ? (
                <ThemePanel
                  design={design}
                  setDesignField={setDesignField}
                  disabled={merging}
                />
              ) : section === "share" ? (
                <SharePanel />
              ) : section === "revenue" ? (
                <MonetizePanel banners={banners} disabled={merging} />
              ) : section === "visibility" ? (
                <VisionPanel
                  value={vision}
                  onChange={setVisionField}
                  disabled={merging}
                />
              ) : (
                <p className="text-sm text-muted-foreground">
                  ส่วนนี้ยังไม่พร้อมใช้งาน
                </p>
              )}
            </section>
          )}

          <div className="relative min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setPanelOpen((o) => !o)}
              aria-label={panelOpen ? "ซ่อนแผงข้อมูล" : "แสดงแผงข้อมูล"}
              className="absolute top-1/2 -left-5 z-10 flex h-10 w-9 -translate-y-1/2 items-center justify-center rounded-md border border-brand/40 bg-brand-soft text-brand hover:bg-brand/10"
            >
              {panelOpen ? (
                <ChevronLeft className="size-4" />
              ) : (
                <ChevronRight className="size-4" />
              )}
            </button>
            <UploadArea
              queue={queue}
              totalPages={totalPages}
              disabled={merging}
              deviceWidth={DEVICES.find((d) => d.id === device).width}
              merge={{
                onClick: merge,
                busy: merging,
                blocker,
                error: mergeError,
              }}
              onBack={() => navigate("/admin")}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function DeviceToggle({ value, onChange }) {
  return (
    <div
      role="radiogroup"
      aria-label="ขนาดหน้าจอตัวอย่าง"
      className="mx-auto flex gap-1 rounded-xl border border-brand-soft bg-background p-1 shadow-sm"
    >
      {DEVICES.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          aria-label={label}
          title={label}
          onClick={() => onChange(id)}
          className={cn(
            "rounded-sm p-2 transition-colors hover:bg-muted",
            value === id && "bg-brand-soft text-brand hover:bg-brand-soft",
          )}
        >
          <Icon className="size-5" />
        </button>
      ))}
    </div>
  );
}

function BookInfoForm({ form, set, setField, disabled }) {
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => e.preventDefault()}>
      <fieldset disabled={disabled} className="contents">
        <Field label="ชื่อหนังสือ" htmlFor="title" required>
          <Input
            id="title"
            maxLength={200}
            value={form.title}
            onChange={set("title")}
            placeholder="เช่น หนังสือพิมพ์ฉบับวันที่ 1 ม.ค. 2570"
            className={fieldClass}
          />
        </Field>
        <Field label="คำอธิบาย" htmlFor="description">
          <textarea
            id="description"
            rows={4}
            value={form.description}
            onChange={set("description")}
            placeholder="ใส่คำอธิบาย"
            className={cn(
              "w-full resize-none rounded-lg border bg-transparent px-2.5 py-1.5 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2",
              fieldClass,
            )}
          />
        </Field>
        <Field label="คำหลัก" htmlFor="keywords">
          <Input
            id="keywords"
            value={form.keywords}
            onChange={set("keywords")}
            placeholder="คั่นด้วย ,"
            className={fieldClass}
          />
        </Field>
        <Field label="หมวดหมู่" htmlFor="category" required>
          <Select
            items={CATEGORY_ITEMS}
            value={form.category || null}
            onValueChange={(v) => setField("category", v ?? "")}
            disabled={disabled}
          >
            <SelectTrigger id="category" className={cn("w-full", fieldClass)}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              <SelectGroup>
                {CATEGORIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      </fieldset>
    </form>
  );
}

function Field({ label, htmlFor, hint, required, children }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium">
        {label}
        {required && <span className="text-destructive"> *</span>}
      </label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

// ---------- รายการไฟล์ ----------

const REORDER_TYPE = "application/x-cypflip-index";
const TABS = [
  { id: "all", label: "ไฟล์ทั้งหมด", match: () => true },
  {
    id: "uploading",
    label: "กำลังอัปโหลด",
    match: (it) => it.status === "queued" || it.status === "uploading",
  },
  { id: "failed", label: "ล้มเหลว", match: (it) => it.status === "failed" },
];

function UploadArea({
  queue,
  totalPages,
  disabled,
  deviceWidth,
  merge,
  onBack,
}) {
  const { items, add, remove, retry, move, sortByName } = queue;
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("all");
  const totalSize = items.reduce((n, it) => n + it.file.size, 0);
  const visible = items.filter(TABS.find((t) => t.id === tab).match);

  // ไฟล์ชุดใหม่เรียงตามชื่อแล้วต่อท้ายรายการเดิม (ไม่ทำลายลำดับที่จัดไว้แล้ว)
  const pick = (fileList) => {
    const files = [...fileList];
    if (!files.length) return;
    const problems = [];
    const bad = files.filter((f) => !typeOf(f.name));
    if (bad.length)
      problems.push(
        `ข้าม ${bad.length} ไฟล์ที่ไม่รองรับ (รับเฉพาะ PDF, JPG, PNG, WebP)`,
      );

    const room = MAX_FILES - items.length;
    const ok = files
      .filter((f) => typeOf(f.name))
      .sort((a, b) => collator.compare(a.name, b.name));
    if (ok.length > room) problems.push(`รวมได้ไม่เกิน ${MAX_FILES} ไฟล์ต่อฉบับ`);
    const accepted = [];
    let size = totalSize;
    for (const f of ok.slice(0, Math.max(room, 0))) {
      if (size + f.size > MAX_TOTAL_SIZE) {
        problems.push(`ไฟล์รวมเกิน 100MB: ข้าม ${f.name}`);
        continue;
      }
      size += f.size;
      accepted.push(f);
    }
    setError(problems.join(" · "));
    if (accepted.length) add(accepted);
  };

  const isFileDrag = (e) => e.dataTransfer.types.includes("Files");
  const openPicker = () => inputRef.current?.click();

  return (
    <div
      onDragOver={(e) => {
        if (disabled || !isFileDrag(e)) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false);
      }}
      onDrop={(e) => {
        if (disabled || !isFileDrag(e)) return;
        e.preventDefault();
        setDragging(false);
        pick(e.dataTransfer.files);
      }}
      className={cn(
        "flex h-full flex-col rounded-2xl transition-colors",
        items.length === 0
          ? "items-center justify-center gap-2 border-2 border-dashed border-brand/70 p-6 text-center"
          : "border bg-background p-6",
        dragging && "border-brand bg-brand-soft",
      )}
    >
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          pick(e.target.files);
          e.target.value = "";
        }}
      />

      {items.length === 0 ? (
        <>
          <svg width="0" height="0" className="absolute" aria-hidden="true">
            <linearGradient id="cloud-gradient" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="var(--brand-border)" />
              <stop offset="50%" stopColor="var(--brand)" />
              <stop offset="100%" stopColor="var(--brand-border)" />
            </linearGradient>
          </svg>
          <Cloud
            className="size-12"
            stroke="url(#cloud-gradient)"
            strokeWidth={1.5}
          />
          <p className="text-lg font-medium">ลากและวางไฟล์ที่นี่</p>
          <p className="text-xs text-muted-foreground">
            PDF หรือรูปภาพ (JPG, PNG, WebP) หลายไฟล์ได้ รวมไม่เกิน 100MB
            <br />
            และจำนวนหน้ารวมไม่เกิน {MAX_PAGES} หน้าต่อ 1 ฉบับ
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={openPicker}
            className="border-radius! border-radius-sm gradient-border mt-1"
          >
            <span className="text-brand">อัปโหลดไฟล์</span>
          </Button>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <button
              type="button"
              onClick={onBack}
              className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-4" />
              กลับ
            </button>
            <span className="h-4 w-px bg-border" aria-hidden="true" />
            <div role="tablist" aria-label="กรองไฟล์" className="flex gap-3">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.id}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    "text-sm text-muted-foreground hover:text-foreground",
                    tab === t.id && "font-medium text-brand hover:text-brand",
                  )}
                >
                  {t.label} ({items.filter(t.match).length})
                </button>
              ))}
            </div>
            <div className="ml-auto flex gap-2">
              <Button
                onClick={openPicker}
                disabled={disabled || items.length >= MAX_FILES}
                className="bg-brand text-white hover:bg-brand/90"
              >
                อัปโหลดไฟล์
              </Button>
              <Button
                variant="secondary"
                onClick={sortByName}
                disabled={disabled}
              >
                เรียงอัตโนมัติ
              </Button>
            </div>
          </div>

          <p className="mt-3 text-xs text-muted-foreground">
            {items.length} ไฟล์ · {totalPages} หน้า · {formatSize(totalSize)} จาก
            100MB · ลากหรือกดลูกศรเพื่อจัดลำดับหน้า
          </p>
          {error && (
            <Alert variant="warning" className="mt-2">
              <AlertCircle aria-hidden="true" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <ol
            className={cn(
              "mt-3 flex min-h-0 min-w-full flex-1 flex-col gap-2 self-center overflow-y-auto",
              deviceWidth,
            )}
          >
            {visible.map((it) => {
              const index = items.indexOf(it);
              return (
                <FileRow
                  key={it.id}
                  item={it}
                  index={index}
                  count={items.length}
                  reorderable={!disabled && tab === "all"}
                  disabled={disabled}
                  onMove={move}
                  onRemove={remove}
                  onRetry={retry}
                />
              );
            })}
            {visible.length === 0 && (
              <li className="py-6 text-center text-sm text-muted-foreground">
                ไม่มีไฟล์
              </li>
            )}
          </ol>

          <div className="mt-4 flex flex-col items-center gap-2">
            <Button
              onClick={merge.onClick}
              disabled={Boolean(merge.blocker) || merge.busy}
              className="h-auto min-h-12 rounded-xl bg-brand px-10 py-2 text-base text-white hover:bg-brand/90"
            >
              {merge.busy && <Loader2 className="animate-spin" />}
              รวมไฟล์และแปลงเป็น Flipbook
            </Button>
            <p
              aria-live="polite"
              className={cn(
                "text-xs text-muted-foreground",
                merge.error && "text-destructive",
              )}
            >
              {merge.error || merge.blocker || ""}
            </p>
          </div>
        </>
      )}
    </div>
  );
}

function FileRow({
  item,
  index,
  count,
  reorderable,
  disabled,
  onMove,
  onRemove,
  onRetry,
}) {
  const [over, setOver] = useState(false);
  const { file, status } = item;

  return (
    <li
      draggable={reorderable}
      onDragStart={(e) => {
        e.dataTransfer.setData(REORDER_TYPE, String(index));
        e.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(e) => {
        if (!reorderable || !e.dataTransfer.types.includes(REORDER_TYPE))
          return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!reorderable || !e.dataTransfer.types.includes(REORDER_TYPE))
          return;
        e.preventDefault();
        setOver(false);
        onMove(Number(e.dataTransfer.getData(REORDER_TYPE)), index);
      }}
      className={cn(
        "flex items-center gap-3 rounded-xl bg-muted/60 px-4 py-3",
        status === "uploading" && "bg-brand-soft",
        status === "failed" && "bg-destructive/5",
        over && "ring-2 ring-brand/40",
        reorderable && "cursor-grab active:cursor-grabbing",
      )}
    >
      <Menu
        className={cn(
          "size-5 shrink-0",
          reorderable ? "text-foreground/70" : "text-muted-foreground/40",
        )}
        aria-hidden="true"
      />
      {item.preview ? (
        <img
          src={item.preview}
          alt=""
          draggable={false}
          className="h-12 w-12 shrink-0 rounded border bg-white object-contain"
        />
      ) : (
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded border bg-white">
          <FileType
            type={getFileType(file.name)}
            size="sm"
            aria-hidden="true"
          />
        </span>
      )}

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm">
          <span className="mr-1.5 text-muted-foreground tabular-nums">
            {index + 1}.
          </span>
          {file.name}
        </p>
        <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground tabular-nums">
          <FileStatus item={item} />
          <span aria-hidden="true">|</span>
          <span>{formatSize(file.size)}</span>
          {item.pages !== null && item.type === "application/pdf" && (
            <span className="ml-1">{item.pages} หน้า</span>
          )}
        </p>
      </div>

      {status === "failed" && !item.invalid && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`อัปโหลด ${file.name} ใหม่`}
          onClick={() => onRetry(item.id)}
        >
          <RotateCw />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`เลื่อน ${file.name} ลง`}
        disabled={!reorderable || index === count - 1}
        onClick={() => onMove(index, index + 1)}
      >
        <ArrowDown />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`เลื่อน ${file.name} ขึ้น`}
        disabled={!reorderable || index === 0}
        onClick={() => onMove(index, index - 1)}
      >
        <ArrowUp />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`ลบ ${file.name}`}
        disabled={disabled}
        onClick={() => onRemove(item.id)}
      >
        <Trash2 />
      </Button>
    </li>
  );
}

function FileStatus({ item }) {
  switch (item.status) {
    case "queued":
      return <span>รอคิว</span>;
    case "uploading":
      return (
        <span className="inline-flex items-center gap-1">
          <Loader2 className="size-3 animate-spin" aria-hidden="true" />
          กำลังอัปโหลด {Math.floor(item.progress * 100)}%
        </span>
      );
    case "done":
      return <span className="text-brand/90">อัปโหลดสำเร็จ!</span>;
    default:
      return (
        <span className="inline-flex items-center gap-1 text-destructive">
          <AlertCircle className="size-3" aria-hidden="true" />
          {item.error ?? "อัปโหลดไม่สำเร็จ"}
        </span>
      );
  }
}
