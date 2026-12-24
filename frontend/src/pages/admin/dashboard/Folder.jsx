import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { ArrowDownToLine, ArrowUpDown, Bolt, ChartPie, ChevronLeft, EllipsisVertical, FileText, Folder as FolderIcon, FolderOutput, FolderPlus, Funnel, List, Pencil, SearchIcon, Share2, Trash2, UnlockIcon } from "lucide-react";
import { createFolder, deleteFolder, listFolders, listUploads, moveUpload, renameFolder } from "@/api";
import { TabBar } from "@/components/admin/TabBar";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/reui/alert";
import { Badge } from "@/components/reui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { issueLabel } from "@/lib/issue";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { ListPagination } from "@/components/admin/ListPagination";

const PAGE_SIZE = 10;

const formatDateTime = (iso) =>
  new Date(iso).toLocaleString("th-TH", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const SUB_TABS = [
  { id: "files", label: "ไฟล์ของฉัน" },
  { id: "trash", label: "ถังขยะ" },
];

const FOLDER_ERRORS = {
  invalid_name: "กรุณากรอกชื่อโฟลเดอร์ ไม่เกิน 100 ตัวอักษร",
  name_taken: "มีโฟลเดอร์ชื่อนี้อยู่แล้ว",
  not_found: "ไม่พบโฟลเดอร์นี้แล้ว",
};

export default function Folder() {
  const [subTab, setSubTab] = useState(SUB_TABS[0].id);
  // โฟลเดอร์ที่เปิดอยู่เก็บใน URL (?folder=<ชื่อ> ชื่อไม่ซ้ำกันในแต่ละคน) ปุ่มย้อนกลับของเบราว์เซอร์จึงใช้ได้
  const [params, setParams] = useSearchParams();
  const folderName = params.get("folder");
  const [folders, setFolders] = useState(null);
  const [foldersError, setFoldersError] = useState(false);
  const [dialog, setDialog] = useState(null); // { mode: "create" | "rename" | "delete", folder? }
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = () => setRefreshKey((k) => k + 1);

  useEffect(() => {
    let ignore = false;
    listFolders()
      .then((list) => {
        if (ignore) return;
        setFolders(list);
        setFoldersError(false);
      })
      .catch(() => !ignore && setFoldersError(true));
    return () => {
      ignore = true;
    };
  }, [refreshKey]);

  const openFolder = (name, options) => setParams(name ? { folder: name } : {}, options);
  const changeTab = (id) => {
    setSubTab(id);
    openFolder(null);
  };
  const current = folderName ? folders?.find((f) => f.name === folderName) : null;

  const onDialogDone = (saved) => {
    const isOpen = current && dialog.folder?.id === current.id;
    if (dialog.mode === "delete" && isOpen) openFolder(null, { replace: true });
    if (dialog.mode === "rename") {
      // อัปเดตชื่อในรายการพร้อม URL ไม่งั้นจะหาโฟลเดอร์ไม่เจอจนกว่าจะโหลดใหม่เสร็จ
      setFolders((list) => list.map((f) => (f.id === saved.id ? saved : f)));
      if (isOpen) openFolder(saved.name, { replace: true });
    }
    setDialog(null);
    refresh();
  };

  return (
    <>
      <div className="flex items-start justify-between border-b">
        <TabBar tabs={SUB_TABS} activeId={subTab} onChange={changeTab} />
        <div>
          <InputGroup>
            <InputGroupInput placeholder="ค้นหาด้วยชื่อโฟลเดอร์, ชื่อไฟล์" />
            <InputGroupAddon align="inline-end">
              <SearchIcon />
            </InputGroupAddon>
          </InputGroup>
          <div className="flex items-center justify-between gap-0 py-2">
            <Button
              variant="ghost"
              aria-label="สร้างโฟลเดอร์"
              title="สร้างโฟลเดอร์"
              disabled={subTab !== "files" || Boolean(folderName)}
              onClick={() => setDialog({ mode: "create" })}
            >
              <FolderPlus />
            </Button>
            <div className="mx-2 min-h-4 border-l border-border" />
            <Button variant="ghost"><List /></Button>
            <Button variant="ghost"><ArrowUpDown /></Button>
            <Button variant="ghost"><Funnel /></Button>
            <Button variant="ghost"><EllipsisVertical /></Button>
          </div>
        </div>
      </div>
      <section id={`panel-${subTab}`} role="tabpanel" aria-labelledby={`tab-${subTab}`} className="flex flex-col gap-4">
        {subTab === "trash" ? (
          <UploadList key="trash" trash />
        ) : (
          <>
            {foldersError && (
              <Alert variant="destructive">
                <AlertTitle>โหลดโฟลเดอร์ไม่สำเร็จ</AlertTitle>
                <AlertDescription>กรุณารีเฟรชหน้านี้</AlertDescription>
              </Alert>
            )}
            {folderName ? (
              <div className="flex items-center gap-2">
                <Button variant="ghost" size="icon" aria-label="กลับไปไฟล์ทั้งหมด" onClick={() => openFolder(null)}>
                  <ChevronLeft />
                </Button>
                <FolderIcon className="size-5 shrink-0 text-brand" aria-hidden="true" />
                <h2 className="min-w-0 truncate text-lg font-medium">
                  {current?.name ?? (folders ? "ไม่พบโฟลเดอร์นี้" : foldersError ? folderName : "กำลังโหลด…")}
                </h2>
                {current && <FolderMenu folder={current} onAction={setDialog} />}
              </div>
            ) : (
              folders?.length > 0 && (
                <ul aria-label="โฟลเดอร์" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                  {folders.map((f) => (
                    <li
                      key={f.id}
                      className="flex items-center gap-1 rounded-xl bg-card pr-2 ring-1 ring-foreground/10 transition-colors hover:bg-brand/5"
                    >
                      <button
                        type="button"
                        onClick={() => openFolder(f.name)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl p-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
                      >
                        <FolderIcon className="size-6 shrink-0 fill-brand/15 text-brand" aria-hidden="true" />
                        <span className="min-w-0">
                          <span className="block truncate text-base font-medium" title={f.name}>{f.name}</span>
                          <span className="block text-xs text-muted-foreground">{f.fileCount} ไฟล์</span>
                        </span>
                      </button>
                      <FolderMenu folder={f} onAction={setDialog} />
                    </li>
                  ))}
                </ul>
              )
            )}
            {/* เปิดโฟลเดอร์อยู่: ต้องรู้ id จากรายการโฟลเดอร์ก่อนจึงโหลดไฟล์ได้ */}
            {(!folderName || current) && (
              <UploadList
                key={current?.id ?? "root"}
                folder={current?.id ?? "root"}
                folders={folders ?? []}
                refreshKey={refreshKey}
                onMoved={refresh}
              />
            )}
          </>
        )}
      </section>
      {dialog && <FolderDialog {...dialog} onClose={() => setDialog(null)} onDone={onDialogDone} />}
    </>
  );
}

function FolderMenu({ folder, onAction }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`จัดการโฟลเดอร์ ${folder.name}`} />}>
        <EllipsisVertical />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuItem onClick={() => onAction({ mode: "rename", folder })}>
          <Pencil />
          เปลี่ยนชื่อ
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onClick={() => onAction({ mode: "delete", folder })}>
          <Trash2 />
          ลบโฟลเดอร์
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const DIALOG_TEXT = {
  create: { title: "สร้างโฟลเดอร์", submit: "สร้าง" },
  rename: { title: "เปลี่ยนชื่อโฟลเดอร์", submit: "บันทึก" },
  delete: { title: "ลบโฟลเดอร์", submit: "ลบโฟลเดอร์" },
};

function FolderDialog({ mode, folder, onClose, onDone }) {
  const [name, setName] = useState(folder?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { title, submit } = DIALOG_TEXT[mode];

  const onSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (mode === "create") onDone(await createFolder(name));
      else if (mode === "rename") onDone(await renameFolder(folder.id, name));
      else onDone(await deleteFolder(folder.id));
    } catch (err) {
      setError(FOLDER_ERRORS[err.message] ?? "ทำรายการไม่สำเร็จ กรุณาลองใหม่");
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          {mode === "delete" ? (
            <DialogDescription className="wrap-break-word">
              ลบโฟลเดอร์ “{folder.name}” ใช่ไหม ไฟล์ข้างในจะไม่ถูกลบ แต่จะย้ายออกมาอยู่นอกโฟลเดอร์
            </DialogDescription>
          ) : (
            <Input
              autoFocus
              required
              maxLength={100}
              aria-label="ชื่อโฟลเดอร์"
              placeholder="ชื่อโฟลเดอร์"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
          {error && <p role="alert" className="text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <DialogClose render={<Button type="button" variant="outline" disabled={busy} />}>ยกเลิก</DialogClose>
            <Button type="submit" variant={mode === "delete" ? "destructive" : "default"} disabled={busy}>
              {submit}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// เมนู ⋮ ของไฟล์: ย้ายไปโฟลเดอร์อื่น หรือนำออกจากโฟลเดอร์
function MoveMenu({ upload, folders, disabled, onMove }) {
  const targets = folders.filter((f) => f.id !== upload.folderId);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" disabled={disabled} aria-label={`ตัวเลือกของ ${issueLabel(upload)}`} />}
      >
        <EllipsisVertical />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuGroup>
          <DropdownMenuLabel>ย้ายไปโฟลเดอร์</DropdownMenuLabel>
          {targets.map((f) => (
            <DropdownMenuItem key={f.id} onClick={() => onMove(upload.id, f.id)}>
              <FolderIcon />
              <span className="truncate">{f.name}</span>
            </DropdownMenuItem>
          ))}
          {targets.length === 0 && <DropdownMenuItem disabled>ยังไม่มีโฟลเดอร์อื่น</DropdownMenuItem>}
        </DropdownMenuGroup>
        {upload.folderId && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onMove(upload.id, null)}>
              <FolderOutput />
              นำออกจากโฟลเดอร์
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// รายการงานอัปโหลดของผู้ใช้ trash = แสดงเฉพาะที่อยู่ในถังขยะ, folder = id ของโฟลเดอร์ หรือ "root" (นอกโฟลเดอร์)
function UploadList({ trash = false, folder, folders, refreshKey, onMoved }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null); // { items, total }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [moving, setMoving] = useState(false);
  const [moveError, setMoveError] = useState(false);

  useEffect(() => {
    let ignore = false; // กันผลของหน้าเก่ามาทับเมื่อกดเปลี่ยนหน้าเร็ว ๆ
    setLoading(true);
    setError(null);
    listUploads(page, PAGE_SIZE, { trash, folder })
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
  }, [page, trash, folder, refreshKey]);

  const move = async (id, target) => {
    setMoving(true);
    setMoveError(false);
    try {
      await moveUpload(id, target);
    } catch {
      setMoveError(true);
    } finally {
      setMoving(false);
      onMoved(); // โหลดรายการและจำนวนไฟล์ในโฟลเดอร์ใหม่
    }
  };

  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));

  return (
    <div className="mx-auto w-full max-w-7xl">
      {moveError && (
        <Alert variant="destructive" className="mb-2">
          <AlertTitle>ย้ายไฟล์ไม่สำเร็จ กรุณาลองใหม่</AlertTitle>
        </Alert>
      )}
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
        <p className="flex justify-center text-brand/60">{trash ? "ไม่มีไฟล์ที่ถูกลบ" : folder !== "root" ? "ยังไม่มีไฟล์ในโฟลเดอร์นี้" : folders.length > 0 ? "ไม่มีไฟล์นอกโฟลเดอร์" : "ยังไม่มีไฟล์ที่คุณอัปโหลด"}</p>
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
                  <MoveMenu upload={u} folders={folders} disabled={moving} onMove={move} />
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