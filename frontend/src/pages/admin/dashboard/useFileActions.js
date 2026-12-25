import { useState } from "react";
import { getIssueCover, getUploadDownload, moveFile, restoreUpload, updateIssue } from "@/api";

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
  const [error, setError] = useState("");
  const [downloadingId, setDownloadingId] = useState(null);

  const runAction = async (action, failText) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(`${failText} ${fileErrorText(err)}`);
    } finally {
      setBusy(false);
      onChanged(); // โหลดรายการและจำนวนไฟล์ในโฟลเดอร์ใหม่
    }
  };
  const move = (file, target) => runAction(() => moveFile(file, target), "ย้ายไฟล์ไม่สำเร็จ");
  const restore = (upload) => runAction(() => restoreUpload(upload.id), "กู้คืนไฟล์ไม่สำเร็จ");
  // จำกัด = ถอนการเผยแพร่ ผู้อ่านเปิดไม่ได้จนกว่าจะเปิดการเข้าถึงอีกครั้ง
  const restrict = (upload, restricted) =>
    runAction(
      () => updateIssue(upload.issueId, { status: restricted ? "unpublished" : "ready" }),
      "เปลี่ยนการเข้าถึงไม่สำเร็จ"
    );

  // ครั้งแรกของไฟล์ที่ต้องรวมหน้าอาจใช้เวลาสักครู่
  const runDownload = async (upload, getLink) => {
    setDownloadingId(upload.id);
    setError("");
    try {
      const { url } = await getLink();
      location.assign(url); // ลิงก์สั่งให้บันทึกเป็นไฟล์ หน้านี้จึงไม่เปลี่ยน
    } catch (err) {
      setError(`ดาวน์โหลดไม่สำเร็จ ${fileErrorText(err)}`);
    } finally {
      setDownloadingId(null);
    }
  };

  const download = (upload) => runDownload(upload, () => getUploadDownload(upload.id));
  const downloadCover = (upload) => runDownload(upload, () => getIssueCover(upload.issueId));

  return { busy, error, move, restore, restrict, download, downloadCover, downloadingId };
}
