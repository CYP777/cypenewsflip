import { useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Cloud, FileText, Laptop, Smartphone, Tablet, X } from "lucide-react";
import EditorSidebar from "@/components/admin/EditorSidebar";
import { SECTIONS } from "@/components/admin/sections";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const MAX_SIZE = 100 * 1024 * 1024;
const ACCEPT = ".pdf,.ppt,.pptx,.doc,.docx,image/png,image/jpeg,image/webp";
const ACCEPT_EXT = /\.(pdf|pptx?|docx?|png|jpe?g|webp)$/i;

// TODO: ดึงหมวดหมู่จาก backend เมื่อมี API
const CATEGORIES = ["หนังสือพิมพ์รายวัน", "นิตยสาร", "ฉบับพิเศษ"];

const DEVICES = [
  { id: "mobile", label: "มือถือ", icon: Smartphone, width: "max-w-sm" },
  { id: "tablet", label: "แท็บเล็ต", icon: Tablet, width: "max-w-2xl" },
  { id: "desktop", label: "คอมพิวเตอร์", icon: Laptop, width: "max-w-none" },
];

const fieldClass = "border-brand/25 focus-visible:border-brand focus-visible:ring-brand/20";

const formatSize = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export default function CreateFlip() {
  const [section, setSection] = useState("info");
  const [panelOpen, setPanelOpen] = useState(true);
  const [device, setDevice] = useState("mobile");
  const [form, setForm] = useState({ title: "", description: "", keywords: "", category: "" });
  const [file, setFile] = useState(null);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const sectionLabel =
    SECTIONS.flatMap((s) => [s, ...(s.children ?? [])]).find((s) => s.id === section)?.label ?? "";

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
                <BookInfoForm form={form} set={set} />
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
            <UploadArea file={file} onFile={setFile} deviceWidth={DEVICES.find((d) => d.id === device).width} />
          </div>
        </div>
      </div>
    </div>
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

function BookInfoForm({ form, set }) {
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => e.preventDefault()}>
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
    </form>
  );
}

function Field({ label, htmlFor, children }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium">
        {label}
      </label>
      {children}
    </div>
  );
}

function UploadArea({ file, onFile, deviceWidth }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");

  // จำนวนหน้า (ไม่เกิน 500) ต้องตรวจฝั่ง backend หลังแปลงไฟล์
  const pick = (f) => {
    if (!f) return;
    if (!ACCEPT_EXT.test(f.name)) return setError("รองรับเฉพาะไฟล์ PDF, PPT, Word และรูปภาพ");
    if (f.size > MAX_SIZE) return setError(`ไฟล์ใหญ่เกิน 100MB (${formatSize(f.size)})`);
    setError("");
    onFile(f);
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        pick(e.dataTransfer.files[0]);
      }}
      className={cn(
        "flex h-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-brand/70 p-6 text-center transition-colors",
        dragging && "border-brand bg-brand-soft",
      )}
    >
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(e) => {
          pick(e.target.files[0]);
          e.target.value = "";
        }}
      />

      {file ? (
        <div className={cn("flex w-full items-center gap-3 rounded-xl border bg-background p-4 text-left", deviceWidth)}>
          <FileText className="size-8 shrink-0 text-brand" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{file.name}</p>
            <p className="text-xs text-muted-foreground">{formatSize(file.size)}</p>
          </div>
          <Button variant="ghost" size="icon-sm" aria-label="ลบไฟล์" onClick={() => onFile(null)}>
            <X />
          </Button>
        </div>
      ) : (
        <>
          <Cloud className="size-12 text-brand/60" strokeWidth={1.5} />
          <p className="text-lg font-medium">ลากและวางไฟล์ที่นี่</p>
          <p className="text-xs text-muted-foreground">
            PDF, PPT, Word, รูปภาพ ขนาดไม่เกิน 100MB
            <br />
            และจำนวนหน้าไม่เกิน 500 หน้าต่อ 1 ไฟล์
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
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
