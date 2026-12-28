import { useState } from "react";
import { replaceIssueFiles } from "@/api";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { issueLabel } from "@/lib/issue";
import UploadArea from "../flipbook/UploadArea";
import { errorText, useUploadQueue } from "../flipbook/useUploadQueue";

// แทนที่ไฟล์ของเอกสารเดิม: ลิงก์และการตั้งค่าคงเดิม
export default function ReplaceDialog({ file, onClose, onSaved }) {
  const queue = useUploadQueue();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const replace = async () => {
    setBusy(true);
    setError("");
    try {
      const { triggered } = await replaceIssueFiles(file.issueId, queue.files);
      if (triggered) toast.success("เริ่มแทนที่ไฟล์แล้ว", { description: issueLabel(file) });
      else toast.warning("ยังเริ่ม worker ไม่ได้", { description: `${issueLabel(file)} จะประมวลผลในรอบดึงไฟล์ถัดไป` });
      onSaved();
    } catch (e) {
      setError(errorText(e, "แทนที่ไฟล์ไม่สำเร็จ กรุณาลองใหม่"));
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open, { reason }) => {
        // เผลอคลิกนอกกรอบต้องไม่ทำให้ไฟล์ที่เลือกไว้หาย
        if (!open && !busy && !(queue.items.length && reason === "outside-press")) onClose();
      }}
    >
      <DialogContent className="h-[min(44rem,calc(100dvh-2rem))] max-w-4xl">
        <DialogTitle className="truncate">แทนที่ไฟล์: {issueLabel(file)}</DialogTitle>
        <DialogDescription>
          ลิงก์ ชื่อ และการตั้งค่าคงเดิม ส่วนลำดับหน้าเริ่มใหม่ตามไฟล์ที่เลือก
          {file.issueStatus && " ผู้อ่านจะเห็นไฟล์เดิมจนกว่าไฟล์ใหม่จะประมวลผลเสร็จ"}
        </DialogDescription>
        <div className="min-h-0 flex-1">
          <UploadArea
            queue={queue}
            disabled={busy}
            merge={{ label: "แทนที่ไฟล์", onClick: replace, busy, error }}
            onBack={onClose}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
