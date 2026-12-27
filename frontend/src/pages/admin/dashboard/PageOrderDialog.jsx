import { useState } from "react";
import { ArrowLeft, ArrowRight, Loader2 } from "lucide-react";
import { getUpload, reorderUploadPages } from "@/api";
import { LoadFailed } from "@/components/admin/LoadFailed";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { useFetch } from "@/hooks/use-fetch";
import { issueLabel } from "@/lib/issue";
import { cn } from "@/lib/utils";

const DRAG_TYPE = "application/x-cypflip-page";

const ERRORS = {
  upload_in_progress: "ไฟล์กำลังประมวลผลอยู่ รอให้เสร็จแล้วลองใหม่",
  pages_not_ready: "ฉบับนี้ถูกแทนที่ด้วยไฟล์อื่นแล้ว จึงจัดเรียงหน้าจากไฟล์นี้ไม่ได้",
  invalid_order: "จำนวนหน้าของไฟล์เปลี่ยนไป กรุณาปิดแล้วเปิดใหม่",
  not_found: "ไม่พบไฟล์นี้แล้ว",
};

export default function PageOrderDialog({ upload, onClose, onSaved }) {
  const { data, error: loadError, retry } = useFetch(upload.id, () => getUpload(upload.id));
  const [reordered, setReordered] = useState(null); // null = ยังไม่ได้ขยับ
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const original = data?.pages ?? [];
  const pages = reordered ?? original;
  const dirty = pages.some((p, i) => p !== original[i]);

  const move = (from, to) => {
    if (from === to) return;
    const next = [...pages];
    next.splice(to, 0, ...next.splice(from, 1));
    setReordered(next);
  };

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      await reorderUploadPages(upload.id, pages.map((p) => p.sourceNo));
      toast.success("บันทึกลำดับหน้าแล้ว", { description: issueLabel(upload) });
      onSaved();
    } catch (e) {
      setError(ERRORS[e.message] ?? "บันทึกไม่สำเร็จ กรุณาลองใหม่");
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open, { reason }) => {
        // เผลอคลิกนอกกรอบต้องไม่ทำให้ลำดับที่จัดไว้หาย
        if (!open && !busy && !(dirty && reason === "outside-press")) onClose();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-4xl">
        <DialogTitle className="truncate">จัดเรียงหน้า: {issueLabel(upload)}</DialogTitle>
        <DialogDescription>ลากภาพหรือกดลูกศรเพื่อย้ายหน้า หน้าแรกจะเป็นหน้าปก</DialogDescription>

        {loadError ? (
          <LoadFailed title="โหลดหน้าไม่สำเร็จ" onRetry={retry} />
        ) : !data ? (
          <Loader2 className="mx-auto my-12 animate-spin text-brand" aria-label="กำลังโหลด" />
        ) : (
          <ol className="grid min-h-0 grid-cols-2 gap-3 overflow-y-auto p-1 sm:grid-cols-4 lg:grid-cols-6">
            {pages.map((p, i) => (
              <PageTile key={p.sourceNo} page={p} index={i} count={pages.length} disabled={busy} onMove={move} />
            ))}
          </ol>
        )}

        {error && <p role="alert" className="text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" className="mr-auto" disabled={busy || !dirty} onClick={() => setReordered(null)}>
            คืนลำดับเดิม
          </Button>
          <DialogClose render={<Button variant="outline" disabled={busy} />}>ยกเลิก</DialogClose>
          <Button disabled={busy || !dirty} onClick={save}>
            {busy && <Loader2 className="animate-spin" />}
            บันทึก
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PageTile({ page, index, count, disabled, onMove }) {
  const [over, setOver] = useState(false);
  const accepts = (e) => !disabled && e.dataTransfer.types.includes(DRAG_TYPE);

  return (
    <li
      draggable={!disabled}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, String(index));
        e.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(e) => {
        if (!accepts(e)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!accepts(e)) return;
        e.preventDefault();
        setOver(false);
        onMove(Number(e.dataTransfer.getData(DRAG_TYPE)), index);
      }}
      className={cn(
        "flex flex-col gap-1 rounded-lg bg-muted/60 p-2",
        !disabled && "cursor-grab active:cursor-grabbing",
        over && "ring-2 ring-brand/60",
      )}
    >
      <img
        src={page.thumb}
        alt={`หน้า ${page.pageNo} เดิม`}
        draggable={false}
        referrerPolicy="no-referrer"
        className="aspect-7/9 w-full rounded-sm border bg-white object-contain"
      />
      <div className="flex items-center justify-between">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`ย้ายหน้า ${index + 1} ไปก่อนหน้า`}
          disabled={disabled || index === 0}
          onClick={() => onMove(index, index - 1)}
        >
          <ArrowLeft />
        </Button>
        <span className="text-xs tabular-nums">{index === 0 ? "ปก" : index + 1}</span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`ย้ายหน้า ${index + 1} ไปถัดไป`}
          disabled={disabled || index === count - 1}
          onClick={() => onMove(index, index + 1)}
        >
          <ArrowRight />
        </Button>
      </div>
    </li>
  );
}
