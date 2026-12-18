import { useEffect, useState } from "react";
import Flipbook from "@/components/Flipbook";
import { getIssuePages, getLatestIssue } from "@/api";

function Reader() {
  const [issue, setIssue] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getLatestIssue()
      .then((latest) => getIssuePages(latest.issueDate))
      .then((data) => !cancelled && setIssue(data))
      .catch((e) => !cancelled && setError(e));
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) {
    const msg = error.status === 401 ? "กรุณาเข้าสู่ระบบเพื่ออ่านฉบับนี้" : "โหลดฉบับล่าสุดไม่สำเร็จ";
    return <p role="alert" className="p-6 text-center text-destructive">{msg}</p>;
  }
  if (!issue) return <p className="p-6 text-center text-muted-foreground">กำลังโหลด…</p>;

  return (
    <main className="flex h-dvh flex-col p-4">
      <h1 className="mb-3 text-lg font-semibold">ฉบับวันที่ {issue.issueDate}</h1>
      <div className="min-h-0 flex-1">
        <Flipbook key={issue.issueDate} issueDate={issue.issueDate} pages={issue.pages} viewer={issue.viewer} />
      </div>
    </main>
  );
}

export default Reader;
