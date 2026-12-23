import { useEffect, useState } from "react";
import { ArrowDownToLine, ArrowUpDown, Bolt, ChartPie, EllipsisVertical, FileText, FolderPlus, Funnel, List, Pencil, SearchIcon, Share2, UnlockIcon } from "lucide-react";
import { listUploads } from "@/api";
import { TabBar } from "@/components/admin/TabBar";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/reui/alert";
import { Badge } from "@/components/reui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { issueLabel } from "@/lib/issue";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { ListPagination } from "@/components/admin/ListPagination";

const PAGE_SIZE = 10;

const formatDateTime = (iso) =>
  new Date(iso).toLocaleString("th-TH", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const SUB_TABS = [
  { id: "files", label: "ไฟล์ของฉัน" },
  { id: "trash", label: "ถังขยะ" },
];

const PANELS = {
  files: FilesTab,
  trash: TrashTab,
};

export default function Folder() {
  const [subTab, setSubTab] = useState(SUB_TABS[0].id);
  const Panel = PANELS[subTab];

  return (
    <>
      <div className="flex items-start justify-between border-b">
        <TabBar tabs={SUB_TABS} activeId={subTab} onChange={setSubTab} />
        <div>
          <InputGroup>
            <InputGroupInput placeholder="ค้นหาด้วยชื่อโฟลเดอร์, ชื่อไฟล์" />
            <InputGroupAddon align="inline-end">
              <SearchIcon />
            </InputGroupAddon>
          </InputGroup>
          <div className="flex items-center justify-between gap-0 py-2">
            <Button variant="ghost"><FolderPlus /></Button>
            <div className="mx-2 min-h-4 border-l border-border" />
            <Button variant="ghost"><List /></Button>
            <Button variant="ghost"><ArrowUpDown /></Button>
            <Button variant="ghost"><Funnel /></Button>
            <Button variant="ghost"><EllipsisVertical /></Button>
          </div>
        </div>
      </div>
      <section id={`panel-${subTab}`} role="tabpanel" aria-labelledby={`tab-${subTab}`}>
        <Panel />
      </section>
    </>
  );
}

function FilesTab() {
  return <UploadList />;
}

function TrashTab() {
  return <UploadList trash />;
}

// รายการงานอัปโหลดของผู้ใช้ trash = แสดงเฉพาะที่อยู่ในถังขยะ
function UploadList({ trash = false }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null); // { items, total }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let ignore = false; // กันผลของหน้าเก่ามาทับเมื่อกดเปลี่ยนหน้าเร็ว ๆ
    setLoading(true);
    setError(null);
    listUploads(page, PAGE_SIZE, { trash })
      .then((res) => {
        if (ignore) return;
        const last = Math.max(1, Math.ceil(res.total / PAGE_SIZE));
        // หน้าที่ขอหายไปแล้ว (เช่น ข้อมูลลดลง) ให้ถอยไปหน้าสุดท้ายที่มีอยู่
        if (page > last) return setPage(last);
        setData(res);
      })
      .catch((e) => !ignore && setError(e))
      .finally(() => !ignore && setLoading(false));
    return () => {
      ignore = true;
    };
  }, [page, trash]);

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
              <Skeleton className="h-22.5 w-17.5 shrink-0 rounded-sm" />
              <CardHeader className="min-w-0 flex-1 gap-2 px-0">
                <Skeleton className="h-5 w-2/3 max-w-80" />
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-5 w-28" />
              </CardHeader>
              {!trash && (
                <CardContent>
                  <Skeleton className="h-8 w-130" />
                </CardContent>
              )}
            </Card>
          ))}
        </div>
      ) : data.items.length === 0 ? (
        <p className="flex justify-center text-brand/60">{trash ? "ไม่มีไฟล์ที่ถูกลบ" : "ยังไม่มีไฟล์ที่คุณอัปโหลด"}</p>
      ) : (
        <div aria-busy={loading} className={`flex flex-col gap-2 ${loading ? "opacity-60" : ""}`}>
          {data.items.map((u) => (
            <Card key={u.id} className="flex-row items-center gap-4 px-4">
              {u.coverThumbUrl ? (
                <img
                  src={u.coverThumbUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="h-22.5 w-17.5 shrink-0 rounded-sm border bg-white object-cover object-top"
                />
              ) : (
                <div className="flex h-22.5 w-17.5 shrink-0 items-center justify-center rounded-sm bg-muted text-muted-foreground">
                  <FileText />
                </div>
              )}
              <CardHeader className="min-w-0 flex-1 px-0">
                <CardTitle className="truncate">{issueLabel(u)}</CardTitle>
                <CardDescription>สร้างเมื่อ {formatDateTime(u.createdAt)}</CardDescription>
                <Badge className="bg-brand/30 text-brand">
                  <UnlockIcon />
                  การเข้าถึงแบบเปิด
                </Badge>
                {u.status === "failed" && u.error && (
                  <CardDescription className="text-destructive">{u.error}</CardDescription>
                )}
              </CardHeader>
              <CardContent className="flex items-center">
                {!trash && <CardAction className="flex items-center">
                  <Button variant="ghost"><Bolt />ปรับแต่ง</Button>
                  <Button variant="ghost"><Pencil />แก้ไขหน้า</Button>
                  <Button variant="ghost"><ArrowDownToLine />ดาวน์โหลด</Button>
                  <Button variant="ghost"><Share2 />แชร์</Button>
                  <Button variant="ghost" disabled><ChartPie />สถิติ</Button>
                  <Button variant="ghost"><EllipsisVertical /></Button>
                </CardAction>}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <ListPagination className="mt-2" page={page} totalPages={totalPages} onChange={setPage} disabled={loading} />
    </div>
  );
}