import { useEffect, useRef, useState } from "react";
import { listJobs, runIngest } from "@/api";
import { toast } from "@/components/ui/toast";

const POLL_INTERVAL = 5000;
const TOAST_ID = "ingest"; // ทุกสถานะใช้ Toast อันเดียวกัน
const START_TIMEOUT = 3 * 60 * 1000; // worker ต้องเริ่มทำงานภายในเวลานี้

const latestIngest = async () => (await listJobs(50)).find((j) => j.type === "ingest");

const showError = (title, description) => toast.error(title, { id: TOAST_ID, description, timeout: 0 });

// แจ้งผลของรอบที่จบแล้ว (รอบ ingest ทำงานอัปโหลดที่ค้างด้วย นับเฉพาะไฟล์จาก Drive)
function showResult({ results, skipped, failures }) {
  const count = results.filter((r) => !r.uploadId).length;
  const message = [
    count ? `ได้ไฟล์ใหม่ ${count} ไฟล์` : "ไม่มีไฟล์ใหม่",
    ...skipped.map((s) => `ข้าม ${s.file}: ${s.reason}`),
    ...failures.map((f) => `${f.file ?? "ผิดพลาด"}: ${f.error}`),
  ].join("\n");
  if (failures.length) showError("ดึงไฟล์จาก Google Drive ไม่สำเร็จบางส่วน", message);
  else if (skipped.length) toast.warning("ดึงไฟล์จาก Google Drive เสร็จแล้ว", { id: TOAST_ID, description: message, timeout: 0 });
  else toast.success("ดึงไฟล์จาก Google Drive เสร็จแล้ว", { id: TOAST_ID, description: message });
}

// สั่งดึงไฟล์จาก Google Drive แล้วติดตามจนจบรอบ
// busy: มีรอบที่กำลังติดตามอยู่, onFinished: เรียกเมื่อจบรอบ
export function useIngest(onFinished) {
  const [busy, setBusy] = useState(false);
  const running = useRef(false); // ค่าเดียวกับ busy ให้ cleanup อ่านค่าล่าสุดได้
  const timer = useRef(null);
  const mounted = useRef(true);
  const finished = useRef(onFinished);
  useEffect(() => {
    finished.current = onFinished;
  });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
      if (running.current) toast.close(TOAST_ID); // ออกจากหน้าแล้วหยุดติดตาม: อย่าให้ Toast หมุนค้าง
      running.current = false;
    };
  }, []);

  const setRunning = (value) => {
    running.current = value;
    setBusy(value);
  };

  // previousId: รอบก่อนหน้าที่สั่ง ใช้แยกว่ารอบใหม่เริ่มหรือยัง
  const watch = (previousId) => {
    const deadline = Date.now() + START_TIMEOUT;
    const poll = async () => {
      const job = await latestIngest().catch(() => null); // ถามไม่สำเร็จ: ลองใหม่รอบหน้า
      if (!mounted.current) return;
      const started = job && job.id !== previousId;
      if (started && job.status !== "running") {
        setRunning(false);
        showResult(job);
        finished.current();
        return;
      }
      if (!started && Date.now() > deadline) {
        setRunning(false);
        showError("worker ยังไม่เริ่มทำงาน", "กรุณาลองสั่งใหม่ หรือตรวจสอบ log ของ worker");
        return;
      }
      timer.current = setTimeout(poll, POLL_INTERVAL);
    };
    timer.current = setTimeout(poll, POLL_INTERVAL);
  };

  const start = async () => {
    setRunning(true);
    toast.loading("กำลังดึงไฟล์จาก Google Drive", { id: TOAST_ID, description: "รายการจะอัปเดตเองเมื่อเสร็จ" });
    try {
      const previous = await latestIngest();
      const { triggered } = await runIngest();
      if (!mounted.current) return;
      if (triggered) return watch(previous?.id);
      setRunning(false);
      showError("สั่งดึงไฟล์ไม่สำเร็จ", "เริ่ม worker ไม่ได้ กรุณาตรวจสอบการตั้งค่า worker");
    } catch (e) {
      if (!mounted.current) return;
      if (e.message === "ingest_in_progress") return watch(); // มีรอบที่กำลังทำอยู่: ติดตามรอบนั้นแทน
      setRunning(false);
      showError("สั่งดึงไฟล์ไม่สำเร็จ", "กรุณาลองใหม่");
    }
  };

  return { busy, start };
}
