import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { listJobs } from "@/api";
import { LoadFailed } from "@/components/admin/LoadFailed";
import { Badge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime } from "@/lib/date";
import { issueLabel } from "@/lib/issue";

const LIMIT = 20;
const POLL_INTERVAL = 5000; // ระหว่างมีรอบที่กำลังทำงาน
const STUCK_AFTER = 60 * 60 * 1000; // เท่ากับที่ POST /admin/ingest ถือว่ารอบนั้นหยุดไปแล้ว

const TYPES = { ingest: "ดึงไฟล์จาก Google Drive", upload: "แปลงไฟล์ที่อัปโหลด" };
const STATUSES = {
  running: { label: "กำลังทำงาน", variant: "info-light" },
  succeeded: { label: "สำเร็จ", variant: "success-light" },
  failed: { label: "มีข้อผิดพลาด", variant: "destructive-light" },
  stuck: { label: "หยุดกลางทาง", variant: "warning-light" },
};

const statusOf = (job) =>
  job.status === "running" && Date.now() - new Date(job.startedAt) > STUCK_AFTER ? "stuck" : job.status;

// ผลการทำงานของ worker รอบล่าสุด ทั้งรอบอัตโนมัติตอนกลางคืนและที่สั่งจากหน้า Admin
export default function Jobs() {
  const [jobs, setJobs] = useState(null);
  const [error, setError] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = () => setRefreshKey((k) => k + 1);

  useEffect(() => {
    let ignore = false;
    let timer;
    const load = async () => {
      try {
        const list = await listJobs(LIMIT);
        if (ignore) return;
        setJobs(list);
        setError(false);
        if (list.some((j) => statusOf(j) === "running")) timer = setTimeout(load, POLL_INTERVAL);
      } catch {
        if (!ignore) setError(true);
      }
    };
    load();
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [refreshKey]);

  return (
    <section id="panel-jobs" role="tabpanel" aria-labelledby="tab-jobs" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-4">
        <p className="text-muted-foreground">การทำงานของ worker {LIMIT} รอบล่าสุด</p>
        <Button variant="outline" onClick={refresh}>
          <RefreshCw />
          รีเฟรช
        </Button>
      </div>
      {error ? (
        <LoadFailed title="โหลดสถานะไม่สำเร็จ" onRetry={refresh} />
      ) : !jobs ? (
        <div aria-busy="true" className="flex flex-col gap-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      ) : jobs.length === 0 ? (
        <p className="flex justify-center text-brand/60">ยังไม่มีการทำงานของ worker</p>
      ) : (
        jobs.map((job) => <JobCard key={job.id} job={job} />)
      )}
    </section>
  );
}

function JobCard({ job }) {
  const { label, variant } = STATUSES[statusOf(job)];
  const { results, skipped, failures } = job;
  const nothing = job.finishedAt && !results.length && !skipped.length && !failures.length;
  return (
    <Card className="gap-2">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {TYPES[job.type]}
          <Badge variant={variant}>{label}</Badge>
        </CardTitle>
        <CardDescription>
          เริ่ม {formatDateTime(job.startedAt)}
          {job.finishedAt && ` · เสร็จ ${formatDateTime(job.finishedAt)}`}
          {job.attempt > 0 && ` · ลองใหม่ครั้งที่ ${job.attempt}`}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm wrap-anywhere empty:hidden">
        {nothing && <p className="text-muted-foreground">ไม่มีไฟล์ใหม่</p>}
        <JobList title="สำเร็จ" items={results.map((r) => `${issueLabel(r)} (${r.pageCount} หน้า) จาก ${r.file}`)} />
        <JobList title="ข้าม" items={skipped.map((s) => `${s.file}: ${s.reason}`)} />
        <JobList title="ล้มเหลว" className="text-destructive" items={failures.map((f) => `${f.file ?? "ทั้งรอบ"}: ${f.error}`)} />
      </CardContent>
    </Card>
  );
}

function JobList({ title, items, className }) {
  if (!items.length) return null;
  return (
    <div className={className}>
      <p className="font-medium">{title} {items.length} ไฟล์</p>
      <ul className="list-disc pl-5">
        {items.map((text, i) => (
          <li key={i}>{text}</li>
        ))}
      </ul>
    </div>
  );
}
