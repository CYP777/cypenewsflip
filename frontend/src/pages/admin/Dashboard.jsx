import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/Status";
import { listAdminIssues, listJobs, listUploads, reprocessIssue, updateIssue } from "@/api";
import { useFetch } from "@/hooks/use-fetch";
import { addMonths, currentMonth, formatMonth, formatShortDate, ISO_MONTH } from "@/lib/date";
import { cn } from "@/lib/utils";

const formatDateTime = (d) =>
  new Date(d).toLocaleString("th-TH", { day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit" });

// ค่าของ <input type="datetime-local"> ตามเวลาเครื่อง
const toLocalInput = (d) => {
  const t = new Date(d);
  t.setMinutes(t.getMinutes() - t.getTimezoneOffset());
  return t.toISOString().slice(0, 16);
};

const ERRORS = {
  403: "บัญชีนี้ไม่มีสิทธิ์เข้าหน้าผู้ดูแล",
  409: "ฉบับนี้กำลังประมวลผลอยู่ รอให้เสร็จก่อน",
  404: "ไม่พบฉบับนี้แล้ว กรุณารีเฟรชหน้า",
};
const errorText = (e) => ERRORS[e?.status] ?? "ทำรายการไม่สำเร็จ กรุณาลองใหม่";

export default function Dashboard() {
  const [params, setParams] = useSearchParams();
  const thisMonth = currentMonth();
  const month = ISO_MONTH.test(params.get("month") ?? "") ? params.get("month") : thisMonth;
  const [reload, setReload] = useState(0);
  const [uploadsKey, setUploadsKey] = useState(0);

  useEffect(() => {
    document.title = "ผู้ดูแล · CypFlip";
  }, []);

  return (
    <div className="min-h-dvh bg-muted/40">
      <header className="flex items-center gap-3 border-b bg-background px-4 py-3">
        <span className="text-xl font-semibold text-brand">CypFlip</span>
        <span className="text-sm text-muted-foreground">ผู้ดูแลระบบ</span>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="ghost" size="sm" nativeButton={false} render={<Link to="/" />}>
            หน้าผู้อ่าน
          </Button>
          <Button size="sm" nativeButton={false} render={<Link to="/admin/create" />} className="bg-brand text-white hover:bg-brand/90">
            <Plus />
            สร้าง Flipbook
          </Button>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-6 p-4">
        <FlowStatus reloadKey={reload} onReload={() => setReload((n) => n + 1)} />
        {/* งานอัปโหลดเสร็จ: โหลดสถานะ Flow และรายการฉบับใหม่ให้เห็นเวอร์ชันล่าสุด */}
        <UploadsPanel reloadKey={uploadsKey} onSettled={() => setReload((n) => n + 1)} />
        <IssueTable
          month={month}
          thisMonth={thisMonth}
          reloadKey={reload}
          onMonth={(m) => setParams({ month: m })}
          onRequeued={() => setUploadsKey((n) => n + 1)}
        />
      </main>
    </div>
  );
}

// ---------- สถานะ Flow (worker) ----------

const JOB_STATUS = {
  running: { label: "กำลังทำงาน", icon: Loader2, className: "text-blue-600", spin: true },
  succeeded: { label: "สำเร็จ", icon: CheckCircle2, className: "text-brand" },
  failed: { label: "ล้มเหลว", icon: XCircle, className: "text-destructive" },
};

function FlowStatus({ reloadKey, onReload }) {
  const { data: jobs, error } = useFetch(`jobs:${reloadKey}`, () => listJobs(8));
  const latest = jobs?.[0];

  return (
    <section aria-labelledby="flow-heading" className="rounded-xl border bg-background p-4">
      <div className="mb-3 flex items-center gap-2">
        <h2 id="flow-heading" className="text-base font-semibold">
          สถานะ Flow ดึงไฟล์รายคืน
        </h2>
        <Button variant="ghost" size="icon-sm" aria-label="รีเฟรช" className="ml-auto" onClick={onReload}>
          <RefreshCw />
        </Button>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">{errorText(error)}</p>
      ) : !jobs ? (
        <Loading />
      ) : !latest ? (
        <p className="text-sm text-muted-foreground">ยังไม่เคยรัน worker</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-[1fr_1fr]">
          <LatestJob job={latest} />
          <div>
            <h3 className="mb-2 text-sm font-medium text-muted-foreground">รอบก่อนหน้า</h3>
            <ul className="flex flex-col gap-1 text-sm">
              {jobs.slice(1).map((j) => (
                <li key={j.id} className="flex items-center gap-2">
                  <JobBadge status={j.status} />
                  <span className="tabular-nums">{formatDateTime(j.startedAt)}</span>
                  <span className="text-muted-foreground">{JOB_TYPE[j.type] ?? j.type}</span>
                  <span className="ml-auto text-muted-foreground">
                    {j.results.length} ไฟล์
                    {j.failures.length > 0 && <span className="text-destructive"> · ล้มเหลว {j.failures.length}</span>}
                  </span>
                </li>
              ))}
              {jobs.length === 1 && <li className="text-muted-foreground">-</li>}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}

const JOB_TYPE = { ingest: "รอบดึงจาก Drive", upload: "อัปโหลดจากหน้า Admin" };

function JobBadge({ status }) {
  const s = JOB_STATUS[status] ?? JOB_STATUS.failed;
  const Icon = s.icon;
  return (
    <span className={cn("inline-flex items-center gap-1 text-sm font-medium", s.className)}>
      <Icon className={cn("size-4", s.spin && "animate-spin")} aria-hidden="true" />
      {s.label}
    </span>
  );
}

function LatestJob({ job }) {
  return (
    <div className="rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <JobBadge status={job.status} />
        <span className="text-sm text-muted-foreground">
          {JOB_TYPE[job.type] ?? job.type} · เริ่ม {formatDateTime(job.startedAt)}
          {job.finishedAt && ` · จบ ${formatDateTime(job.finishedAt)}`}
          {job.attempt > 0 && ` · retry ครั้งที่ ${job.attempt}`}
        </span>
      </div>

      <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
        <Stat label="แปลงสำเร็จ" value={job.results.length} />
        <Stat label="ข้ามไฟล์" value={job.skipped.length} tone={job.skipped.length ? "warn" : undefined} />
        <Stat label="ล้มเหลว" value={job.failures.length} tone={job.failures.length ? "error" : undefined} />
      </dl>

      {job.results.length > 0 && (
        <ul className="mt-3 text-sm">
          {job.results.map((r) => (
            <li key={`${r.issueDate}-${r.version}`}>
              {r.issueDate} · v{r.version} · {r.pageCount} หน้า
            </li>
          ))}
        </ul>
      )}
      {[...job.failures, ...job.skipped].length > 0 && (
        <ul className="mt-3 flex flex-col gap-1 text-sm">
          {job.failures.map((f, i) => (
            <li key={`f${i}`} className="text-destructive">
              {f.file ?? "ระบบ"}: {f.error}
            </li>
          ))}
          {job.skipped.map((s, i) => (
            <li key={`s${i}`} className="text-amber-700 dark:text-amber-400">
              {s.file}: {s.reason}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Stat({ label, value, tone }) {
  return (
    <div className="rounded-md bg-muted/60 py-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "text-lg font-semibold tabular-nums",
          tone === "warn" && "text-amber-700 dark:text-amber-400",
          tone === "error" && "text-destructive"
        )}
      >
        {value}
      </dd>
    </div>
  );
}

// ---------- งานอัปโหลดจากหน้า Admin ----------

const UPLOAD_STATUS = {
  queued: { label: "รอคิว", className: "bg-muted text-muted-foreground" },
  processing: { label: "กำลังแปลงไฟล์", className: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300" },
  done: { label: "เสร็จแล้ว", className: "bg-brand-soft text-brand" },
  failed: { label: "ล้มเหลว", className: "bg-destructive/10 text-destructive" },
};
const POLL_MS = 5000;

function UploadsPanel({ reloadKey, onSettled }) {
  const [tick, setTick] = useState(0);
  const { data } = useFetch(`uploads:${reloadKey}:${tick}`, () => listUploads(5));
  // เก็บผลล่าสุดไว้แสดงระหว่างโหลดรอบใหม่ (ไม่ให้กระพริบทุก 5 วินาที)
  const [uploads, setUploads] = useState(null);
  if (data && data !== uploads) setUploads(data);
  const active = uploads?.some((u) => u.status === "queued" || u.status === "processing");

  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setTick((n) => n + 1), POLL_MS);
    return () => clearInterval(t);
  }, [active]);

  const wasActive = useRef(false);
  useEffect(() => {
    if (wasActive.current && !active) onSettled();
    wasActive.current = Boolean(active);
  }, [active, onSettled]);

  if (!uploads?.length) return null;
  return (
    <section aria-labelledby="uploads-heading" className="rounded-xl border bg-background p-4">
      <h2 id="uploads-heading" className="mb-3 text-base font-semibold">
        อัปโหลดล่าสุด
      </h2>
      <ul className="divide-y text-sm">
        {uploads.map((u) => {
          const s = UPLOAD_STATUS[u.status] ?? UPLOAD_STATUS.failed;
          return (
            <li key={u.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="font-medium">{formatShortDate(u.issueDate)}</span>
              <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium", s.className)}>
                {u.status === "processing" && <Loader2 className="size-3 animate-spin" aria-hidden="true" />}
                {s.label}
              </span>
              <span className="text-muted-foreground">
                {u.fileCount} ไฟล์ · {(u.totalSize / 1024 / 1024).toFixed(1)} MB
                {u.status === "done" && ` · v${u.version} · ${u.pageCount} หน้า`}
              </span>
              <span className="ml-auto text-xs text-muted-foreground tabular-nums">{formatDateTime(u.createdAt)}</span>
              {u.error && <p className="w-full text-xs text-destructive">{u.error}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ---------- รายการฉบับ ----------

function issueState(it) {
  if (it.status === "unpublished") return { label: "ถอนแล้ว", className: "bg-muted text-muted-foreground" };
  if (new Date(it.publishAt) > new Date()) return { label: "รอเผยแพร่", className: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" };
  return { label: "เผยแพร่แล้ว", className: "bg-brand-soft text-brand" };
}

function IssueTable({ month, thisMonth, reloadKey, onMonth, onRequeued }) {
  const { data, error } = useFetch(`issues:${month}:${reloadKey}`, () => listAdminIssues(month));
  // ผลจากการแก้แต่ละฉบับ ทับข้อมูลที่โหลดมา (ไม่ต้องโหลดทั้งเดือนใหม่)
  const [patched, setPatched] = useState({});
  const issues = data?.map((it) => patched[it.issueDate] ?? it);
  const onChange = (it) => setPatched((p) => ({ ...p, [it.issueDate]: it }));

  return (
    <section aria-labelledby="issues-heading" className="rounded-xl border bg-background p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 id="issues-heading" className="mr-auto text-base font-semibold">
          ฉบับประจำ{formatMonth(month)}
        </h2>
        <Button variant="outline" size="icon" aria-label="เดือนก่อนหน้า" onClick={() => onMonth(addMonths(month, -1))}>
          <ChevronLeft />
        </Button>
        <label htmlFor="admin-month" className="sr-only">เลือกเดือน</label>
        <Input
          id="admin-month"
          type="month"
          value={month}
          onChange={(e) => ISO_MONTH.test(e.target.value) && onMonth(e.target.value)}
          className="h-8 w-auto"
        />
        {/* ฉบับของเดือนหน้าอาจเข้ามาแล้ว (อัปโหลดล่วงหน้า) จึงเลื่อนไปได้ 1 เดือน */}
        <Button
          variant="outline"
          size="icon"
          aria-label="เดือนถัดไป"
          disabled={month > thisMonth}
          onClick={() => onMonth(addMonths(month, 1))}
        >
          <ChevronRight />
        </Button>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">{errorText(error)}</p>
      ) : !issues ? (
        <Loading />
      ) : issues.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">ไม่มีฉบับในเดือนนี้</p>
      ) : (
        <ul className="divide-y">
          {issues.map((it) => (
            <IssueRow key={it.issueDate} issue={it} onChange={onChange} onRequeued={onRequeued} />
          ))}
        </ul>
      )}
    </section>
  );
}

function IssueRow({ issue, onChange, onRequeued }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [when, setWhen] = useState("");
  const state = issueState(issue);
  const unpublished = issue.status === "unpublished";

  const run = async (fn) => {
    setBusy(true);
    setError("");
    try {
      onChange(await fn());
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const toggle = () => {
    if (!unpublished && !confirm(`ถอนฉบับ ${issue.issueDate} ออกจากการเผยแพร่? ผู้อ่านจะเปิดฉบับนี้ไม่ได้จนกว่าจะเผยแพร่อีกครั้ง`)) return;
    run(() => updateIssue(issue.issueDate, { status: unpublished ? "ready" : "unpublished" }));
  };

  const reprocess = async () => {
    const msg = issue.fromUpload
      ? `ประมวลผลฉบับ ${issue.issueDate} ใหม่จากไฟล์ที่อัปโหลดไว้ตอนนี้เลย?`
      : `ประมวลผลฉบับ ${issue.issueDate} ใหม่จากไฟล์ใน Google Drive ในรอบถัดไปของ worker?`;
    if (!confirm(msg)) return;
    if ((await run(() => reprocessIssue(issue.issueDate))) && issue.fromUpload) onRequeued();
  };

  const saveSchedule = async (e) => {
    e.preventDefault();
    if (!when) return;
    if (await run(() => updateIssue(issue.issueDate, { publishAt: new Date(when).toISOString() }))) setEditing(false);
  };

  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {issue.coverThumbUrl ? (
          <img
            src={issue.coverThumbUrl}
            alt=""
            draggable={false}
            referrerPolicy="no-referrer"
            className="h-16 w-12 shrink-0 rounded border bg-white object-cover object-top"
          />
        ) : (
          <div className="h-16 w-12 shrink-0 rounded border bg-muted" aria-hidden="true" />
        )}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link to={`/issues/${issue.issueDate}`} className="font-medium hover:underline">
              {formatShortDate(issue.issueDate)}
            </Link>
            <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", state.className)}>{state.label}</span>
            {issue.reprocessPending && (
              <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                รอประมวลผลใหม่
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {issue.pageCount} หน้า · v{issue.version}
            {issue.fileName && ` · ${issue.fileName}`} · เผยแพร่ {formatDateTime(issue.publishAt)}
          </p>
          {issue.lastError && (
            <p className="mt-1 flex items-center gap-1 text-xs text-destructive">
              <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
              แปลงไฟล์ล่าสุดล้มเหลว: {issue.lastError}
            </p>
          )}
          {error && (
            <p role="alert" className="mt-1 text-xs text-destructive">
              {error}
            </p>
          )}
        </div>
      </div>

      {editing ? (
        <form onSubmit={saveSchedule} className="flex flex-wrap items-center gap-2">
          <label htmlFor={`when-${issue.issueDate}`} className="sr-only">
            เวลาเผยแพร่ใหม่
          </label>
          <Input
            id={`when-${issue.issueDate}`}
            type="datetime-local"
            required
            value={when}
            onChange={(e) => setWhen(e.target.value)}
            className="h-8 w-auto"
          />
          <Button type="submit" size="sm" disabled={busy}>
            บันทึก
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
            ยกเลิก
          </Button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-1">
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setWhen(toLocalInput(issue.publishAt));
              setEditing(true);
            }}
          >
            <CalendarClock />
            เลื่อนเวลา
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={toggle}>
            {unpublished ? <Eye /> : <EyeOff />}
            {unpublished ? "เผยแพร่อีกครั้ง" : "ถอน"}
          </Button>
          <Button size="sm" variant="outline" disabled={busy || issue.reprocessPending} onClick={reprocess}>
            <RotateCcw />
            ประมวลผลใหม่
          </Button>
        </div>
      )}
    </li>
  );
}
