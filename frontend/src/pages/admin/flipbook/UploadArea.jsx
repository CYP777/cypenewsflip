import { useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Cloud,
  Loader2,
  Menu,
  RotateCw,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { FileType, getFileType } from "@/components/reui/file-type";
import { cn } from "@/lib/utils";
import { collator, formatSize, MAX_FILES, MAX_PAGES, MAX_TOTAL_SIZE, typeOf } from "./useUploadQueue";

const ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp";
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

// รายการไฟล์ของ useUploadQueue พร้อมปุ่มส่ง merge = { label, onClick, busy, error }
export default function UploadArea({
  queue,
  disabled,
  deviceWidth,
  merge,
  onBack,
}) {
  const { items, totalPages, blocker, add, remove, retry, move, sortByName } = queue;
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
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
    if (problems.length)
      toast.warning("เพิ่มไฟล์ได้ไม่ครบ", { description: problems.join("\n") });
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
              disabled={Boolean(blocker) || merge.busy}
              className="h-auto min-h-12 rounded-xl bg-brand px-10 py-2 text-base text-white hover:bg-brand/90"
            >
              {merge.busy && <Loader2 className="animate-spin" />}
              {merge.label}
            </Button>
            <p
              aria-live="polite"
              className={cn(
                "text-xs text-muted-foreground",
                merge.error && "text-destructive",
              )}
            >
              {merge.error || blocker || ""}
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
