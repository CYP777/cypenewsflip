import { useEffect, useRef, useState } from "react";
import { listJobs, runIngest } from "@/api";

const POLL_INTERVAL = 5000;
const START_TIMEOUT = 3 * 60 * 1000; // worker ต้องเริ่มทำงานภายในเวลานี้

const latestIngest = async () => (await listJobs(50)).find((j) => j.type === "ingest");

// ผลของรอบที่จบแล้ว (รอบ ingest ทำงานอัปโหลดที่ค้างด้วย นับเฉพาะไฟล์จาก Drive)
function summarize({ results, skipped, failures }) {
  const count = results.filter((r) => !r.uploadId).length;
  const message = [
    count ? `ได้ไฟล์ใหม่ ${count} ไฟล์` : "ไม่มีไฟล์ใหม่",
    ...skipped.map((s) => `ข้าม ${s.file}: ${s.reason}`),
    ...failures.map((f) => `${f.file ?? "ผิดพลาด"}: ${f.error}`),
  ].join(" • ");
  return failures.length
    ? { title: "ดึงไฟล์จาก Google Drive ไม่สำเร็จบางส่วน", message, error: true }
    : { title: "ดึงไฟล์จาก Google Drive เสร็จแล้ว", message };
}

// สั่งดึงไฟล์จาก Google Drive แล้วติดตามจนจบรอบ
// ingest: null | { busy?, title?, message?, error? }, onFinished: เรียกเมื่อจบรอบ
export function useIngest(onFinished) {
  const [ingest, setIngest] = useState(null);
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
    };
  }, []);

  // previousId: รอบก่อนหน้าที่สั่ง ใช้แยกว่ารอบใหม่เริ่มหรือยัง
  const watch = (previousId) => {
    const deadline = Date.now() + START_TIMEOUT;
    const poll = async () => {
      const job = await latestIngest().catch(() => null); // ถามไม่สำเร็จ: ลองใหม่รอบหน้า
      if (!mounted.current) return;
      const started = job && job.id !== previousId;
      if (started && job.status !== "running") {
        setIngest(summarize(job));
        finished.current();
        return;
      }
      if (!started && Date.now() > deadline) {
        setIngest({ title: "worker ยังไม่เริ่มทำงาน", message: "กรุณาลองสั่งใหม่ หรือตรวจสอบ log ของ worker", error: true });
        return;
      }
      timer.current = setTimeout(poll, POLL_INTERVAL);
    };
    timer.current = setTimeout(poll, POLL_INTERVAL);
  };

  const start = async () => {
    setIngest({ busy: true, title: "กำลังดึงไฟล์จาก Google Drive", message: "รายการจะอัปเดตเองเมื่อเสร็จ" });
    try {
      const previous = await latestIngest();
      const { triggered } = await runIngest();
      if (!mounted.current) return;
      if (triggered) watch(previous?.id);
      else setIngest({ title: "สั่งดึงไฟล์ไม่สำเร็จ", message: "เริ่ม worker ไม่ได้ กรุณาตรวจสอบการตั้งค่า worker", error: true });
    } catch (e) {
      if (!mounted.current) return;
      if (e.message === "ingest_in_progress") return watch(); // มีรอบที่กำลังทำอยู่: ติดตามรอบนั้นแทน
      setIngest({ title: "สั่งดึงไฟล์ไม่สำเร็จ", message: "กรุณาลองใหม่", error: true });
    }
  };

  return { ingest, start };
}
