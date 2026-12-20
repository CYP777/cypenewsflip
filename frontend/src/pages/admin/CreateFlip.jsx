import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  ArrowDown,
  ArrowDownAZ,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  FileText,
  GripVertical,
  Laptop,
  Loader2,
  Plus,
  Smartphone,
  Tablet,
  Upload,
  X,
} from "lucide-react";
import EditorSidebar from "@/components/admin/EditorSidebar";
import { SECTIONS } from "@/components/admin/sections";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createUpload, listAdminIssues, putFile, submitUpload } from "@/api";
import { cn } from "@/lib/utils";

// ตรงกับที่ backend รับ (routes/admin.js): PDF + รูปภาพ ไม่เกิน 50 ไฟล์ รวมไม่เกิน 100MB, worker จำกัด 200 หน้ารวม
const MAX_TOTAL_SIZE = 100 * 1024 * 1024;
const MAX_FILES = 50;
const ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp";
const TYPE_BY_EXT = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
const typeOf = (name) => TYPE_BY_EXT[/\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase()];

// เรียงชื่อแบบตัวเลข: p2 มาก่อน p10
const collator = new Intl.Collator("th", { numeric: true, sensitivity: "base" });
const byName = (a, b) => collator.compare(a.file.name, b.file.name);

// TODO: ดึงหมวดหมู่จาก backend เมื่อมี API
const CATEGORIES = ["หนังสือพิมพ์รายวัน", "นิตยสาร", "ฉบับพิเศษ"];

const DEVICES = [
  { id: "mobile", label: "มือถือ", icon: Smartphone, width: "max-w-sm" },
  { id: "tablet", label: "แท็บเล็ต", icon: Tablet, width: "max-w-2xl" },
  { id: "desktop", label: "คอมพิวเตอร์", icon: Laptop, width: "max-w-none" },
];

const fieldClass = "border-brand/25 focus-visible:border-brand focus-visible:ring-brand/20";

const formatSize = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
// 05:00 ของวันที่ฉบับ ในรูปแบบของ <input type="datetime-local">
const defaultPublishAt = (date) => (date ? `${date}T05:00` : "");

const SUBMIT_ERRORS = {
  upload_in_progress: "ฉบับวันนี้กำลังประมวลผลอยู่ รอให้เสร็จก่อนแล้วค่อยอัปโหลดใหม่",
  too_large: "ไฟล์รวมกันใหญ่เกิน 100MB",
  too_many_files: `อัปโหลดได้ไม่เกิน ${MAX_FILES} ไฟล์ต่อฉบับ`,
  invalid_file: "มีไฟล์ที่ไม่รองรับ (รับเฉพาะ PDF และรูปภาพ JPG, PNG, WebP)",
  invalid_date: "วันที่ฉบับไม่ถูกต้อง",
  invalid_publish_at: "เวลาเผยแพร่ไม่ถูกต้อง",
  file_missing: "ไฟล์ขึ้นที่เก็บไม่ครบ กรุณาลองใหม่",
  put_failed: "อัปโหลดไฟล์ขึ้นที่เก็บไม่สำเร็จ ตรวจการเชื่อมต่อแล้วลองใหม่",
  forbidden: "บัญชีนี้ไม่มีสิทธิ์สร้างฉบับ",
};

let nextId = 0;

export default function CreateFlip() {
  const navigate = useNavigate();
  const [section, setSection] = useState("info");
  const [panelOpen, setPanelOpen] = useState(true);
  const [device, setDevice] = useState("mobile");
  const [form, setForm] = useState({
    issueDate: "",
    publishAt: "",
    title: "",
    description: "",
    keywords: "",
    category: "",
  });
  const [items, setItems] = useState([]);
  // null = ยังไม่ส่ง, { loaded, total } = กำลังอัปโหลด, "submitting" = ไฟล์ขึ้นครบ กำลังส่งให้ worker
  const [progress, setProgress] = useState(null);
  const [submitError, setSubmitError] = useState("");
  const busy = progress !== null;

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const setIssueDate = (e) => {
    const date = e.target.value;
    // เวลาเผยแพร่ตามวันที่ฉบับ ถ้ายังไม่ได้แก้เอง
    setForm((f) => ({
      ...f,
      issueDate: date,
      publishAt: !f.publishAt || f.publishAt === defaultPublishAt(f.issueDate) ? defaultPublishAt(date) : f.publishAt,
    }));
  };
  const sectionLabel =
    SECTIONS.flatMap((s) => [s, ...(s.children ?? [])]).find((s) => s.id === section)?.label ?? "";

  // คืน object URL ของภาพตัวอย่างเมื่อออกจากหน้า
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  useEffect(() => () => itemsRef.current.forEach((it) => it.preview && URL.revokeObjectURL(it.preview)), []);

  const canSubmit = form.issueDate && items.length > 0 && !busy;

  const submit = async () => {
    if (!canSubmit) return;
    setSubmitError("");
    try {
      const month = form.issueDate.slice(0, 7);
      const exists = (await listAdminIssues(month)).some((it) => it.issueDate === form.issueDate);
      if (
        exists &&
        !confirm(`มีฉบับวันที่ ${form.issueDate} อยู่แล้ว ต้องการแทนที่ด้วยไฟล์ชุดนี้หรือไม่? ฉบับเดิมจะเก็บไว้เป็นประวัติ`)
      )
        return;

      const total = items.reduce((n, it) => n + it.file.size, 0);
      setProgress({ loaded: 0, total });
      const { id, files } = await createUpload({
        issueDate: form.issueDate,
        publishAt: form.publishAt ? new Date(form.publishAt).toISOString() : undefined,
        issueTitle: form.title.trim() || undefined,
        files: items.map((it) => ({ name: it.file.name, size: it.file.size, type: it.type })),
      });

      // อัปทีละไฟล์ตามลำดับ (ไม่ยิงพร้อมกันหลายสิบไฟล์บนเน็ตมือถือ)
      let done = 0;
      for (const [i, it] of items.entries()) {
        await putFile(files[i].putUrl, it.file, it.type, (loaded) => setProgress({ loaded: done + loaded, total }));
        done += it.file.size;
      }

      setProgress("submitting");
      await submitUpload(id);
      navigate(`/admin?month=${month}`);
    } catch (e) {
      setSubmitError(SUBMIT_ERRORS[e.message] ?? "สร้างฉบับไม่สำเร็จ กรุณาลองใหม่");
      setProgress(null);
    }
  };

  return (
    <div className="flex h-dvh gap-5 bg-background p-4">
      <EditorSidebar active={section} onSelect={setSection} />

      <div className="flex min-w-0 flex-1 flex-col gap-6">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
          <span />
          <DeviceToggle value={device} onChange={setDevice} />
          <div className="flex justify-end">
            <SubmitButton disabled={!canSubmit} progress={progress} onClick={submit} />
          </div>
        </div>
        {submitError && (
          <p role="alert" className="-mt-4 text-center text-sm text-destructive">
            {submitError}
          </p>
        )}

        <div className="flex min-h-0 flex-1 gap-5">
          {panelOpen && (
            <section className="w-80 shrink-0 overflow-y-auto rounded-2xl border border-brand/40 p-6">
              <h1 className="mb-5 text-xl font-medium">{sectionLabel}</h1>
              {section === "info" ? (
                <BookInfoForm form={form} set={set} setIssueDate={setIssueDate} disabled={busy} />
              ) : (
                <p className="text-sm text-muted-foreground">ส่วนนี้ยังไม่พร้อมใช้งาน</p>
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
              {panelOpen ? <ChevronLeft className="size-4" /> : <ChevronRight className="size-4" />}
            </button>
            <UploadArea
              items={items}
              setItems={setItems}
              disabled={busy}
              deviceWidth={DEVICES.find((d) => d.id === device).width}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function SubmitButton({ disabled, progress, onClick }) {
  const label =
    progress === null
      ? "สร้างฉบับ"
      : progress === "submitting"
        ? "กำลังส่งให้ระบบแปลงไฟล์…"
        : `กำลังอัปโหลด ${Math.floor((progress.loaded / progress.total) * 100)}%`;
  return (
    <Button onClick={onClick} disabled={disabled} className="bg-brand text-white hover:bg-brand/90">
      {progress === null ? <Upload /> : <Loader2 className="animate-spin" />}
      <span aria-live="polite">{label}</span>
    </Button>
  );
}

function DeviceToggle({ value, onChange }) {
  return (
    <div role="radiogroup" aria-label="ขนาดหน้าจอตัวอย่าง" className="mx-auto flex gap-1 rounded-xl border bg-background p-1 shadow-sm">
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
            "rounded-lg p-2 transition-colors hover:bg-muted",
            value === id && "bg-brand-soft text-brand hover:bg-brand-soft",
          )}
        >
          <Icon className="size-5" />
        </button>
      ))}
    </div>
  );
}

function BookInfoForm({ form, set, setIssueDate, disabled }) {
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => e.preventDefault()}>
      <fieldset disabled={disabled} className="contents">
        <Field label="วันที่ฉบับ" htmlFor="issueDate" required>
          <Input id="issueDate" type="date" required value={form.issueDate} onChange={setIssueDate} className={fieldClass} />
        </Field>
        <Field label="เวลาเผยแพร่" htmlFor="publishAt" hint="ค่าเริ่มต้น 05:00 ของวันที่ฉบับ">
          <Input
            id="publishAt"
            type="datetime-local"
            value={form.publishAt}
            onChange={set("publishAt")}
            className={fieldClass}
          />
        </Field>
        <Field label="ชื่อหนังสือ" htmlFor="title">
          <Input id="title" value={form.title} onChange={set("title")} placeholder="เช่น หนังสือพิมพ์ประจำวัน" className={fieldClass} />
        </Field>
        <Field label="คำอธิบาย" htmlFor="description">
          <textarea
            id="description"
            rows={4}
            value={form.description}
            onChange={set("description")}
            placeholder="ใส่คำอธิบาย"
            className={cn(
              "w-full resize-none rounded-lg border bg-transparent px-2.5 py-1.5 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-3",
              fieldClass,
            )}
          />
        </Field>
        <Field label="คำหลัก" htmlFor="keywords">
          <Input id="keywords" value={form.keywords} onChange={set("keywords")} placeholder="คั่นด้วย ," className={fieldClass} />
        </Field>
        <Field label="หมวดหมู่" htmlFor="category">
          <div className="relative">
            <select
              id="category"
              value={form.category}
              onChange={set("category")}
              className={cn(
                "h-8 w-full appearance-none rounded-lg border bg-transparent px-2.5 pr-8 text-sm outline-none focus-visible:ring-3",
                !form.category && "text-muted-foreground",
                fieldClass,
              )}
            >
              <option value="" disabled>
                เลือกหมวดหมู่
              </option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c} className="text-foreground">
                  {c}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          </div>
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

function UploadArea({ items, setItems, disabled, deviceWidth }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const totalSize = items.reduce((n, it) => n + it.file.size, 0);

  // ไฟล์ชุดใหม่เรียงตามชื่อแล้วต่อท้ายรายการเดิม (ไม่ทำลายลำดับที่จัดไว้แล้ว)
  const add = (fileList) => {
    const files = [...fileList];
    if (!files.length) return;
    const bad = files.filter((f) => !typeOf(f.name));
    const ok = files.filter((f) => typeOf(f.name));
    const problems = [];
    if (bad.length) problems.push(`ข้าม ${bad.length} ไฟล์ที่ไม่รองรับ (รับเฉพาะ PDF, JPG, PNG, WebP)`);

    const room = MAX_FILES - items.length;
    if (ok.length > room) problems.push(`อัปโหลดได้ไม่เกิน ${MAX_FILES} ไฟล์ต่อฉบับ`);
    const accepted = [];
    let size = totalSize;
    for (const f of ok.slice(0, Math.max(room, 0))) {
      if (size + f.size > MAX_TOTAL_SIZE) {
        problems.push(`ไฟล์รวมเกิน 100MB: ข้าม ${f.name}`);
        continue;
      }
      size += f.size;
      const type = typeOf(f.name);
      accepted.push({ id: nextId++, file: f, type, preview: type.startsWith("image/") ? URL.createObjectURL(f) : null });
    }
    setError(problems.join(" · "));
    if (accepted.length) setItems((list) => [...list, ...accepted.sort(byName)]);
  };

  const remove = (id) =>
    setItems((list) => {
      const it = list.find((x) => x.id === id);
      if (it?.preview) URL.revokeObjectURL(it.preview);
      return list.filter((x) => x.id !== id);
    });
  const move = (from, to) =>
    setItems((list) => {
      if (to < 0 || to >= list.length || from === to) return list;
      const next = [...list];
      next.splice(to, 0, next.splice(from, 1)[0]);
      return next;
    });

  const isFileDrag = (e) => e.dataTransfer.types.includes("Files");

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
        add(e.dataTransfer.files);
      }}
      className={cn(
        "flex h-full flex-col items-center gap-2 overflow-y-auto rounded-2xl border-2 border-dashed border-brand/70 p-6 text-center transition-colors",
        items.length === 0 && "justify-center",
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
          add(e.target.files);
          e.target.value = "";
        }}
      />

      {items.length === 0 ? (
        <>
          <Cloud className="size-12 text-brand/60" strokeWidth={1.5} />
          <p className="text-lg font-medium">ลากและวางไฟล์ที่นี่</p>
          <p className="text-xs text-muted-foreground">
            PDF หรือรูปภาพ (JPG, PNG, WebP) หลายไฟล์ได้ รวมไม่เกิน 100MB
            <br />
            และจำนวนหน้ารวมไม่เกิน 200 หน้าต่อ 1 ฉบับ
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => inputRef.current?.click()}
            className="mt-1 border-brand/50 text-brand hover:bg-brand-soft hover:text-brand"
          >
            อัปโหลดไฟล์
          </Button>
        </>
      ) : (
        <div className={cn("flex w-full flex-col gap-3 text-left", deviceWidth)}>
          <div className="flex flex-wrap items-center gap-2">
            <p className="mr-auto text-sm">
              <span className="font-medium">{items.length} ไฟล์</span>
              <span className="text-muted-foreground"> · {formatSize(totalSize)} / 100 MB</span>
            </p>
            <Button
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => setItems((list) => [...list].sort(byName))}
            >
              <ArrowDownAZ />
              เรียงตามชื่อ
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={disabled || items.length >= MAX_FILES}
              onClick={() => inputRef.current?.click()}
              className="border-brand/50 text-brand hover:bg-brand-soft hover:text-brand"
            >
              <Plus />
              เพิ่มไฟล์
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            ระบบจะเรียงหน้าตามลำดับนี้ ลากเพื่อย้าย หรือใช้ปุ่มลูกศร ไฟล์ PDF หลายหน้านับต่อกันทั้งไฟล์
          </p>
          <ol className="flex flex-col gap-2">
            {items.map((it, i) => (
              <FileRow
                key={it.id}
                item={it}
                index={i}
                count={items.length}
                disabled={disabled}
                onMove={move}
                onRemove={remove}
              />
            ))}
          </ol>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function FileRow({ item, index, count, disabled, onMove, onRemove }) {
  const [over, setOver] = useState(false);
  const { file } = item;

  return (
    <li
      draggable={!disabled}
      onDragStart={(e) => {
        e.dataTransfer.setData(REORDER_TYPE, String(index));
        e.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(REORDER_TYPE)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes(REORDER_TYPE)) return;
        e.preventDefault();
        setOver(false);
        onMove(Number(e.dataTransfer.getData(REORDER_TYPE)), index);
      }}
      className={cn(
        "flex items-center gap-2 rounded-xl border bg-background p-2 pr-1",
        over && "border-brand ring-2 ring-brand/20",
        !disabled && "cursor-grab active:cursor-grabbing",
      )}
    >
      <GripVertical className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="w-6 shrink-0 text-center text-xs text-muted-foreground tabular-nums">{index + 1}</span>
      {item.preview ? (
        <img src={item.preview} alt="" draggable={false} className="h-12 w-9 shrink-0 rounded border object-cover" />
      ) : (
        <span className="flex h-12 w-9 shrink-0 items-center justify-center rounded border bg-brand-soft">
          <FileText className="size-5 text-brand" aria-hidden="true" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{file.name}</p>
        <p className="text-xs text-muted-foreground">
          {item.type === "application/pdf" ? "PDF" : "รูปภาพ"} · {formatSize(file.size)}
        </p>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`เลื่อน ${file.name} ขึ้น`}
        disabled={disabled || index === 0}
        onClick={() => onMove(index, index - 1)}
      >
        <ArrowUp />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`เลื่อน ${file.name} ลง`}
        disabled={disabled || index === count - 1}
        onClick={() => onMove(index, index + 1)}
      >
        <ArrowDown />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={`ลบ ${file.name}`} disabled={disabled} onClick={() => onRemove(item.id)}>
        <X />
      </Button>
    </li>
  );
}
