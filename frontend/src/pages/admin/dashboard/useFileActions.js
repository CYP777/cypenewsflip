import { useState } from "react";
import { moveFile, restoreUpload, updateIssue } from "@/api";

const FILE_ERRORS = {
  upload_in_progress: "ไฟล์นี้กำลังประมวลผล กรุณาลองใหม่เมื่อเสร็จแล้ว",
  folder_not_found: "ไม่พบโฟลเดอร์นี้แล้ว",
  not_found: "ไม่พบไฟล์นี้แล้ว",
};
export const fileErrorText = (err) => FILE_ERRORS[err.message] ?? "กรุณาลองใหม่";

// การกระทำกับไฟล์ในรายการ onChanged: เรียกทุกครั้งที่จบ ไม่ว่าสำเร็จหรือไม่
export function useFileActions(onChanged) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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

  return { busy, error, move, restore, restrict };
}
