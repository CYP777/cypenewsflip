import { useEffect, useState } from "react";
import Flipbook from "@/components/Flipbook";
import { Button } from "@/components/ui/button";
import { getIssuePages, getLatestIssue, redirectToLogin } from "@/api";

const LOGIN_ERRORS = {
  expired: "การเข้าสู่ระบบหมดเวลา",
  rejected: "เข้าสู่ระบบไม่สำเร็จ",
  missing_claims: "บัญชีขององค์กรไม่มีอีเมล กรุณาติดต่อผู้ดูแล",
  account_inactive: "บัญชีนี้ถูกระงับการใช้งาน",
};

function Reader() {
  const [issue, setIssue] = useState(null);
  const [error, setError] = useState(null);
  const loginError = new URLSearchParams(location.search).get("login_error");

  useEffect(() => {
    if (loginError) return;
    let cancelled = false;
    getLatestIssue()
      .then((latest) => getIssuePages(latest.issueDate))
      .then((data) => !cancelled && setIssue(data))
      .catch((e) => {
        if (cancelled) return;
        if (e.status === 401) redirectToLogin();
        else setError(e);
      });
    return () => {
      cancelled = true;
    };
  }, [loginError]);

  // login ล้มเหลว: ไม่ redirect อัตโนมัติ กันวนลูป
  if (loginError) {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 p-6 text-center">
        <p className="text-destructive">{LOGIN_ERRORS[loginError] ?? LOGIN_ERRORS.rejected}</p>
        <Button onClick={redirectToLogin}>เข้าสู่ระบบอีกครั้ง</Button>
      </div>
    );
  }
  if (error) return <p role="alert" className="p-6 text-center text-destructive">โหลดฉบับล่าสุดไม่สำเร็จ</p>;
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
