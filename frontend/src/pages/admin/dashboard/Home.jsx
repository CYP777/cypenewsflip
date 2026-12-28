import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router";
import { Bolt, ChartPie, ChevronDown, FileText, Pencil, Share2, Upload } from "lucide-react";
import { listFolders, listRecentIssues } from "@/api";
import { Button } from "@/components/ui/button";
import { TabBar } from "@/components/admin/TabBar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LoadFailed } from "@/components/admin/LoadFailed";
import { ListPagination } from "@/components/admin/ListPagination";
import { useFetch } from "@/hooks/use-fetch";
import { formatDateTime } from "@/lib/date";
import { issueLabel } from "@/lib/issue";
import { GoogleDrive } from "@dev.icons/react";
import { AccessBadge, CardLink, DeleteFileDialog, DownloadButton, EditLink, FileMenu, FileNotes, ScheduleDialog, ShareDialog } from "./FileActions";
import PageOrderDialog from "./PageOrderDialog";
import ReplaceDialog from "./ReplaceDialog";
import { useFileActions } from "./useFileActions";
import { useIngest } from "./useIngest";

const PAGE_SIZE = 5;

const SUB_TABS = [
  { id: "recent", label: "แก้ไขล่าสุด" },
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
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = () => setRefreshKey((k) => k + 1);
  const { busy: ingesting, start } = useIngest(refresh);
  const { data: folders } = useFetch("folders", listFolders);

  // สั่ง worker ดึงไฟล์จาก Google Drive ทันที แล้วสลับไปแท็บไฟล์จาก Drive
  const openPipeline = () => {
    setSubTab("pipeline");
    start();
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
              <DropdownMenuItem key={id} onClick={task} disabled={id === "pipeline" && ingesting}>
                <Icon />
                {label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <TabBar tabs={SUB_TABS} activeId={subTab} onChange={setSubTab} />
      <section id={`panel-${subTab}`} role="tabpanel" aria-labelledby={`tab-${subTab}`}>
        <RecentList key={subTab} source={source} emptyMessage={empty} folders={folders} refreshKey={refreshKey} onChanged={refresh} />
      </section>
    </>
  );
}

// รายการฉบับที่แก้ไขล่าสุด source: "drive" = ดึงมาจาก Google Drive, "upload" = อัปโหลดจากหน้า Admin, ไม่ส่ง = ทั้งหมด
function RecentList({ source, emptyMessage, folders, refreshKey, onChanged }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const { busy, move, restrict, reprocess, download, downloadCover, downloadingId } = useFileActions(onChanged);
  const [dialog, setDialog] = useState(null); // { type: "order" | "share" | "schedule" | "replace" | "delete", file }
  const closeDialog = () => setDialog(null);
  const closeAndRefresh = () => {
    setDialog(null);
    onChanged();
  };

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
  }, [page, source, refreshKey]);

  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));

  return (
    <div className="mx-auto w-full max-w-7xl">
      {error ? (
        <LoadFailed title="โหลดรายการไฟล์ไม่สำเร็จ" onRetry={onChanged} />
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
          {data.items.map((u) => {
            const editable = u.upload ?? (u.fromDrive ? u : null);
            const own = u.upload?.own ? u.upload : null; // ดาวน์โหลดและลบได้เฉพาะไฟล์ของตัวเอง
            const file = {
              ...(editable ?? { ...u, own: false }),
              issueId: u.id,
              issueStatus: u.status,
              status: u.upload?.status ?? "done", // สถานะการประมวลผล (ฉบับจาก Drive มีฉบับแล้ว = เสร็จแล้ว)
              publishAt: u.publishAt,
              reprocessPending: u.reprocessPending,
              folderId: u.folderId,
            };
            return (
              <Card key={u.id} className="relative flex-row items-center gap-4 px-4 transition-colors hover:bg-brand/5 has-[>img:first-child]:pt-(--card-spacing) *:[img:first-child]:rounded-sm">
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
                  <CardTitle className="truncate">
                    {editable ? (
                      <CardLink upload={editable} />
                    ) : u.slug ? (
                      <Link to={`/issues/${encodeURIComponent(u.slug)}`} className="outline-none hover:underline focus-visible:underline">
                        {issueLabel(u)}
                      </Link>
                    ) : (
                      issueLabel(u)
                    )}
                  </CardTitle>
                  <CardDescription>แก้ไขล่าสุดเมื่อ {formatDateTime(u.updatedAt)}</CardDescription>
                  <AccessBadge status={u.status} access={u.access} />
                  <FileNotes file={file} />
                  {u.lastError && (
                    <CardDescription className="text-destructive">{u.lastError}</CardDescription>
                  )}
                </CardHeader>
                <CardContent className="flex items-center">
                  <CardAction className="relative z-10 flex items-center">
                    {editable && (
                      <>
                        <Button variant="ghost" nativeButton={false} render={<EditLink upload={editable} />}><Bolt />ปรับแต่ง</Button>
                        <Button
                          variant="ghost"
                          aria-haspopup="dialog"
                          disabled={!editable.pageCount}
                          onClick={() => setDialog({ type: "order", file: editable })}
                        >
                          <Pencil />แก้ไขหน้า
                        </Button>
                      </>
                    )}
                    {own && <DownloadButton upload={own} downloadingId={downloadingId} onDownload={download} />}
                    <Button variant="ghost" aria-haspopup="dialog" onClick={() => setDialog({ type: "share", file: u })}>
                      <Share2 />แชร์
                    </Button>
                    <Button variant="ghost" disabled><ChartPie />สถิติ</Button>
                    <FileMenu
                      upload={file}
                      folders={folders ?? []}
                      disabled={busy}
                      onMove={move}
                      onRestrict={restrict}
                      onSchedule={(target) => setDialog({ type: "schedule", file: target })}
                      onReplace={(target) => setDialog({ type: "replace", file: target })}
                      onReprocess={reprocess}
                      onDownloadCover={downloadCover}
                      onDelete={(file) => setDialog({ type: "delete", file })}
                    />
                  </CardAction>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <ListPagination className="mt-2" page={page} totalPages={totalPages} onChange={setPage} disabled={loading} />
      {dialog?.type === "order" && <PageOrderDialog upload={dialog.file} onClose={closeDialog} onSaved={closeAndRefresh} />}
      {dialog?.type === "share" && <ShareDialog issue={dialog.file} onClose={closeDialog} />}
      {dialog?.type === "schedule" && <ScheduleDialog file={dialog.file} onClose={closeDialog} onSaved={closeAndRefresh} />}
      {dialog?.type === "replace" && <ReplaceDialog file={dialog.file} onClose={closeDialog} onSaved={closeAndRefresh} />}
      {dialog?.type === "delete" && <DeleteFileDialog upload={dialog.file} onClose={closeDialog} onDeleted={closeAndRefresh} />}
    </div>
  );
}
