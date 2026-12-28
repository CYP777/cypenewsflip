import { useState } from "react";
import { getIssueCover, getUploadDownload, moveFile, reprocessIssue, restoreUpload, updateIssue } from "@/api";
import { toast } from "@/components/ui/toast";
import { issueLabel } from "@/lib/issue";

const FILE_ERRORS = {
  upload_in_progress: "ไฟล์นี้กำลังประมวลผล กรุณาลองใหม่เมื่อเสร็จแล้ว",
  folder_not_found: "ไม่พบโฟลเดอร์นี้แล้ว",
  not_found: "ไม่พบไฟล์นี้แล้ว",
  pdf_unavailable: "รวมไฟล์นี้เป็น PDF ไม่ได้จนกว่าจะประมวลผลเสร็จ",
};
export const fileErrorText = (err) => FILE_ERRORS[err.message] ?? "กรุณาลองใหม่";

// การกระทำกับไฟล์ในรายการ onChanged: เรียกทุกครั้งที่จบ ไม่ว่าสำเร็จหรือไม่ (ยกเว้นดาวน์โหลด ซึ่งไม่เปลี่ยนข้อมูล)
export function useFileActions(onChanged) {
  const [busy, setBusy] = useState(false);
  const [downloadingId, setDownloadingId] = useState(null);

  const runAction = async (file, action, doneText, failText) => {
    setBusy(true);
    try {
      await action();
      toast.success(doneText, { description: issueLabel(file) });
    } catch (err) {
      toast.error(failText, { description: fileErrorText(err) });
    } finally {
      setBusy(false);
      onChanged(); // โหลดรายการและจำนวนไฟล์ในโฟลเดอร์ใหม่
    }
  };
  const move = (file, target) =>
    runAction(file, () => moveFile(file, target), target ? "ย้ายไฟล์แล้ว" : "นำไฟล์ออกจากโฟลเดอร์แล้ว", "ย้ายไฟล์ไม่สำเร็จ");
  const restore = (upload) =>
    runAction(upload, () => restoreUpload(upload.id), "กู้คืนไฟล์แล้ว", "กู้คืนไฟล์ไม่สำเร็จ");
  // จำกัด = ถอนการเผยแพร่ ผู้อ่านเปิดไม่ได้จนกว่าจะเปิดการเข้าถึงอีกครั้ง
  const restrict = (upload, restricted) =>
    runAction(
      upload,
      () => updateIssue(upload.issueId, { status: restricted ? "unpublished" : "ready" }),
      restricted ? "จำกัดการเข้าถึงแล้ว" : "เปิดการเข้าถึงแล้ว",
      "เปลี่ยนการเข้าถึงไม่สำเร็จ"
    );

  const reprocess = async (file) => {
    setBusy(true);
    try {
      const { upload, triggered } = await reprocessIssue(file.issueId);
      if (triggered) toast.success("เริ่มประมวลผลใหม่แล้ว", { description: issueLabel(file) });
      else if (upload)
        toast.warning("ยังเริ่ม worker ไม่ได้", { description: `${issueLabel(file)} จะประมวลผลในรอบดึงไฟล์ถัดไป` });
      else
        toast.success("รอประมวลผลใหม่ในรอบดึงไฟล์ถัดไป", {
          description: "ถ้าต้องการให้เริ่มทันที กดอัปโหลดไฟล์ > ดึงไฟล์จาก Google Drive ในหน้าแรก",
        });
    } catch (err) {
      toast.error("สั่งประมวลผลใหม่ไม่สำเร็จ", { description: fileErrorText(err) });
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  // ครั้งแรกของไฟล์ที่ต้องรวมหน้าอาจใช้เวลาสักครู่
  const runDownload = async (upload, getLink) => {
    setDownloadingId(upload.id);
    try {
      const { url } = await getLink();
      location.assign(url); // ลิงก์สั่งให้บันทึกเป็นไฟล์ หน้านี้จึงไม่เปลี่ยน
    } catch (err) {
      toast.error("ดาวน์โหลดไม่สำเร็จ", { description: fileErrorText(err) });
    } finally {
      setDownloadingId(null);
    }
  };

  const download = (upload) => runDownload(upload, () => getUploadDownload(upload.id));
  const downloadCover = (upload) => runDownload(upload, () => getIssueCover(upload.issueId));

  return { busy, move, restore, restrict, reprocess, download, downloadCover, downloadingId };
}
