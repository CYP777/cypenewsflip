import { useState, useEffect } from "react";
import { useNavigate } from "react-router";
import { ArrowDownToLine, Bolt, ChartPie, ChevronDown, EllipsisVertical, FileText, Icon, Pencil,
  Share2, UnlockIcon, Upload } from "lucide-react";
import { listRecentIssues, runIngest } from "@/api";
import { Button } from "@/components/ui/button";
import { TabBar } from "@/components/admin/TabBar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/reui/alert";
import { Badge } from "@/components/reui/badge";
import { ListPagination } from "@/components/admin/ListPagination";
import { issueLabel } from "@/lib/issue";
import { GoogleDrive } from "@dev.icons/react";

const PAGE_SIZE = 5;

const formatDateTime = (iso) =>
  new Date(iso).toLocaleString("th-TH", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const SUB_TABS = [
  { id: "recent", label: "เปิดล่าสุด" },
  { id: "pipeline", label: "ดึงจาก Google Drive" },
  { id: "upload", label: "อัปโหลดจากคุณ" },
];

const PANELS = {
  recent: { source: undefined, empty: "ไม่พบไฟล์การทำงาน" },
  pipeline: { source: "drive", empty: "ไม่มีไฟล์ที่ดึงมาจาก Google Drive" },
  upload: { source: "upload", empty: "ไม่มีไฟล์ที่คุณอัปโหลด" },
};

export default function Home() {
  const [subTab, setSubTab] = useState(SUB_TABS[0].id);
  const { source, empty } = PANELS[subTab];
  const navigate = useNavigate();
  const [ingest, setIngest] = useState(null); // { busy } | { title, message, error }
  const [refreshKey, setRefreshKey] = useState(0);

  // สั่ง worker ดึงไฟล์จาก Google Drive ทันที แล้วสลับไปแท็บไฟล์จาก Drive
  const openPipeline = async () => {
    setIngest({ busy: true });
    try {
      const { triggered } = await runIngest();
      setIngest(
        triggered
          ? { title: "เริ่มดึงไฟล์จาก Google Drive แล้ว", message: "ไฟล์ใหม่จะขึ้นในรายการเมื่อแปลงเสร็จ" }
          : { title: "สั่งดึงไฟล์ไม่สำเร็จ", message: "ยังไม่ได้ตั้งค่า worker (ตอน dev ให้รัน npm run ingest ใน worker)", error: true }
      );
      setSubTab("pipeline");
      setRefreshKey((k) => k + 1);
    } catch (e) {
      setIngest({
        title: "สั่งดึงไฟล์ไม่สำเร็จ",
        message: e.message === "ingest_in_progress" ? "กำลังดึงไฟล์อยู่ รอรอบนี้เสร็จก่อน" : e.message,
        error: true,
      });
    }
  };
  const openPicker = () => navigate("/admin/create");

  const tasks = [
    { id: "pipeline", label: "ดึงไฟล์จาก Google Drive", icon: GoogleDrive, task: openPipeline },
    { id: "upload", label: "อัปโหลดไฟล์จากเครื่อง", icon: Upload , task: openPicker },
  ];

  return (
    <>
      <div className="flex items-end justify-end">
        <DropdownMenu>
          <DropdownMenuTrigger className="ml-auto flex cursor-pointer items-center gap-2 rounded-md px-4 py-2 text-base font-medium text-brand outline-none border border-dashed hover:text-brand/70 focus-visible:ring-2 focus-visible:ring-brand/50 data-popup-open:[&>svg:last-child]:rotate-180 data-popup-open:text-brand/70">
            <Upload className="size-4" />
            อัปโหลดไฟล์
            <ChevronDown className="size-4 transition-transform" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-48">
            {tasks.map(({ id, label, icon: Icon, task }) => (
              <DropdownMenuItem key={id} onClick={task} disabled={id === "pipeline" && ingest?.busy}>
                <Icon />
                {label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {ingest?.title && (
        <Alert variant={ingest.error ? "destructive" : undefined} className="mx-auto mb-2 w-full max-w-7xl">
          <AlertTitle>{ingest.title}</AlertTitle>
          <AlertDescription>{ingest.message}</AlertDescription>
        </Alert>
      )}
      <TabBar tabs={SUB_TABS} activeId={subTab} onChange={setSubTab} />
      <section id={`panel-${subTab}`} role="tabpanel" aria-labelledby={`tab-${subTab}`}>
        <RecentList key={`${subTab}-${refreshKey}`} source={source} emptyMessage={empty} />
      </section>
    </>
  );
}

// รายการฉบับที่แก้ไขล่าสุด source: "drive" = ดึงมาจาก Google Drive, "upload" = อัปโหลดจากหน้า Admin, ไม่ส่ง = ทั้งหมด
function RecentList({ source, emptyMessage }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let ignore = false; // กันผลของหน้าเก่ามาทับเมื่อกดเปลี่ยนหน้าเร็ว ๆ
    setLoading(true);
    setError(null);
    listRecentIssues(page, PAGE_SIZE, { source })
      .then((res) => {
        if (ignore) return;
        const last = Math.max(1, Math.ceil(res.total / PAGE_SIZE));
        if (page > last) return setPage(last);
        setData(res);
      })
      .catch((e) => !ignore && setError(e))
      .finally(() => !ignore && setLoading(false));
    return () => {
      ignore = true;
    };
  }, [page, source]);

  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));

  return (
    <div className="mx-auto w-full max-w-7xl">
      {error ? (
        <Alert variant="destructive">
          <AlertTitle>โหลดรายการไฟล์ไม่สำเร็จ</AlertTitle>
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      ) : loading && !data ? (
        <div aria-busy="true" className="flex flex-col gap-2">
          {Array.from({ length: PAGE_SIZE }, (_, i) => (
            <Card key={i} className="flex-row items-center gap-4 px-4">
              <Skeleton className="h-22.5 w-17.5 shrink-0 rounded-none" />
              <CardHeader className="min-w-0 flex-1 gap-2 px-0">
                <Skeleton className="h-5 w-2/3 max-w-80" />
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-5 w-28" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-8 w-130" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : data.items.length === 0 ? (
        <p className="flex justify-center text-brand/60">{emptyMessage}</p>
      ) : (
        <div aria-busy={loading} className={`flex flex-col gap-2 ${loading ? "opacity-60" : ""}`}>
          {data.items.map((u) => (
            <Card key={u.id} className="flex-row items-center gap-4 px-4 has-[>img:first-child]:pt-(--card-spacing) *:[img:first-child]:rounded-sm">
              {u.coverThumbUrl ? (
                <img
                  src={u.coverThumbUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="h-22.5 w-17.5 shrink-0 rounded-sm border bg-white object-cover object-center"
                />
              ) : (
                <div className="flex h-22.5 w-17.5 shrink-0 items-center justify-center rounded-sm bg-muted text-muted-foreground">
                  <FileText />
                </div>
              )}
              <CardHeader className="min-w-0 flex-1 px-0">
                <CardTitle className="truncate">{issueLabel(u)}</CardTitle>
                <CardDescription>เปิดล่าสุดเมื่อ {formatDateTime(u.updatedAt)}</CardDescription>
                <Badge className="bg-brand/30 text-brand">
                  <UnlockIcon />
                  การเข้าถึงแบบเปิด
                </Badge>
                {u.lastError && (
                  <CardDescription className="text-destructive">{u.lastError}</CardDescription>
                )}
              </CardHeader>
              <CardContent className="flex items-center">
                <CardAction className="flex items-center">
                  <Button variant="ghost"><Bolt />ปรับแต่ง</Button>
                  <Button variant="ghost"><Pencil />แก้ไขหน้า</Button>
                  <Button variant="ghost"><ArrowDownToLine />ดาวน์โหลด</Button>
                  <Button variant="ghost"><Share2 />แชร์</Button>
                  <Button variant="ghost" disabled><ChartPie />สถิติ</Button>
                  <Button variant="ghost"><EllipsisVertical /></Button>
                </CardAction>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <ListPagination className="mt-2" page={page} totalPages={totalPages} onChange={setPage} disabled={loading} />
    </div>
  );
}