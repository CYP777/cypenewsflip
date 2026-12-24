import { useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { ArrowDownToLine, ArrowUpDown, Bolt, ChartPie, ChevronLeft, EllipsisVertical, FileText, Folder as FolderIcon, FolderOutput, FolderPlus, Funnel, LayoutGrid, List, Lock, Pencil, RefreshCw, RotateCcw, SearchIcon, Share2, Trash2, UnlockIcon } from "lucide-react";
import { createFolder, deleteFolder, deleteUpload, listFolders, listUploads, moveUpload, renameFolder, restoreUpload, updateIssue } from "@/api";
import { TabBar } from "@/components/admin/TabBar";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/reui/alert";
import { Badge } from "@/components/reui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ACCESS_OPTIONS } from "@/lib/access";
import { editPath, issueLabel } from "@/lib/issue";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { ListPagination } from "@/components/admin/ListPagination";
import PageOrderDialog from "./PageOrderDialog";

const PAGE_SIZE = 10;

function EditLink({ upload, ...props }) {
  const { pathname, search } = useLocation();
  return <Link to={editPath(upload)} state={{ id: upload.id, from: pathname + search }} {...props} />;
}

function CardLink({ upload }) {
  return (
    <EditLink
      upload={upload}
      className="outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-brand/50 focus-visible:after:ring-inset"
    >
      {issueLabel(upload)}
    </EditLink>
  );
}

const formatDateTime = (iso) =>
  new Date(iso).toLocaleString("th-TH", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const SUB_TABS = [
  { id: "files", label: "ไฟล์ของฉัน" },
  { id: "trash", label: "ถังขยะ" },
];

const SORTS = [
  { id: "newest", label: "ใหม่สุดก่อน" },
  { id: "oldest", label: "เก่าสุดก่อน" },
  { id: "name", label: "ชื่อ ก-ฮ, A-Z" },
  { id: "name-desc", label: "ชื่อ ฮ-ก, Z-A" },
];

const PUBLISH_OPTIONS = [
  { id: "", label: "ทั้งหมด" },
  { id: "published", label: "เผยแพร่แล้ว" },
  { id: "scheduled", label: "ตั้งเวลาเผยแพร่" },
  { id: "unpublished", label: "ถอนการเผยแพร่" },
  { id: "not_ready", label: "ยังไม่พร้อม (กำลังประมวลผลหรือไม่สำเร็จ)" },
];

const ACCESS_FILTERS = [
  { id: "", label: "ทั้งหมด" },
  ...ACCESS_OPTIONS.map(({ id, label }) =>
    id === "open" ? { id, label } : { id, label: `${label} (ยังไม่เปิดใช้งาน)`, disabled: true }
  ),
];

const CREATED_OPTIONS = [
  { id: "", label: "ทั้งหมด" },
  { id: "today", label: "วันนี้", days: 1 },
  { id: "7d", label: "7 วันล่าสุด", days: 7 },
  { id: "30d", label: "30 วันล่าสุด", days: 30 },
  { id: "90d", label: "90 วันล่าสุด", days: 90 },
  { id: "365d", label: "1 ปีล่าสุด", days: 365 },
];

const createdFromOf = (id) => {
  const days = CREATED_OPTIONS.find((o) => o.id === id)?.days;
  return days && new Date(Date.now() + (7 - (days - 1) * 24) * 3600 * 1000).toISOString().slice(0, 10);
};

const NO_FILTERS = { publish: "", access: "", created: "" };
const hasFilters = (filters) => Object.values(filters).some(Boolean);
const DEFAULT_DISPLAY = { view: "list", sort: "newest", filters: NO_FILTERS };

const FOLDER_ERRORS = {
  invalid_name: "กรุณากรอกชื่อโฟลเดอร์ ไม่เกิน 100 ตัวอักษร",
  name_taken: "มีโฟลเดอร์ชื่อนี้อยู่แล้ว",
  not_found: "ไม่พบโฟลเดอร์นี้แล้ว",
};

export default function Folder() {
  const [subTab, setSubTab] = useState(SUB_TABS[0].id);
  const [params, setParams] = useSearchParams();
  const folderName = params.get("folder");
  const [folders, setFolders] = useState(null);
  const [foldersError, setFoldersError] = useState(false);
  const [dialog, setDialog] = useState(null); // { mode: "create" | "rename" | "delete", folder? }
  const [refreshKey, setRefreshKey] = useState(0);
  const [display, setDisplay] = useState(DEFAULT_DISPLAY);
  const { view, sort, filters } = display;
  const [filterOpen, setFilterOpen] = useState(false);
  const changeDisplay = (changes) => setDisplay((d) => ({ ...d, ...changes }));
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
  const sortedFolders = sort === "name-desc" ? folders?.toReversed() : folders;
  const isTrash = subTab === "trash";
  const nextView = view === "list" ? "grid" : "list";
  const viewLabel = nextView === "grid" ? "แสดงไฟล์แบบตาราง" : "แสดงไฟล์แบบรายการ";

  const onDialogDone = (saved) => {
    const isOpen = current && dialog.folder?.id === current.id;
    if (dialog.mode === "delete" && isOpen) openFolder(null, { replace: true });
    if (dialog.mode === "rename") {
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
            <Button
              variant="ghost"
              aria-label={viewLabel}
              title={viewLabel}
              disabled={isTrash}
              onClick={() => changeDisplay({ view: nextView })}
            >
              {nextView === "grid" ? <LayoutGrid /> : <List />}
            </Button>
            <ChoiceMenu
              label="เรียงลำดับ"
              icon={<ArrowUpDown />}
              options={SORTS}
              value={sort}
              defaultValue={DEFAULT_DISPLAY.sort}
              onChange={(id) => changeDisplay({ sort: id })}
              disabled={isTrash}
            />
            <Button
              variant="ghost"
              aria-label={hasFilters(filters) ? "ตัวกรอง (กำลังใช้งาน)" : "ตัวกรอง"}
              title={hasFilters(filters) ? "ตัวกรอง (กำลังใช้งาน)" : "ตัวกรอง"}
              aria-haspopup="dialog"
              className={hasFilters(filters) ? "text-brand" : undefined}
              disabled={isTrash}
              onClick={() => setFilterOpen(true)}
            >
              <Funnel />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger
                disabled={isTrash}
                render={<Button variant="ghost" aria-label="ตัวเลือกเพิ่มเติม" title="ตัวเลือกเพิ่มเติม" />}
              >
                <EllipsisVertical />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onClick={refresh}>
                  <RefreshCw />
                  รีเฟรชรายการ
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setDisplay(DEFAULT_DISPLAY)}>
                  <RotateCcw />
                  คืนค่าการแสดงผลเริ่มต้น
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>
      <section id={`panel-${subTab}`} role="tabpanel" aria-labelledby={`tab-${subTab}`} className="flex flex-col gap-4">
        {subTab === "trash" ? (
          <>
            <UploadList key="trash" trash refreshKey={refreshKey} onChanged={refresh} />
            <p className="text-center text-xs text-muted-foreground">
              รู้หรือไม่? ไฟล์ที่กู้คืนจะยังจำกัดการเข้าถึงอยู่ เปิดการเข้าถึงได้จากเมนูของไฟล์ในแท็บ “ไฟล์ของฉัน”
              <br />
              ส่วนไฟล์ที่ลบตอนรอประมวลผลจะกลับไปรอคิว และเผยแพร่ตามเวลาที่ตั้งไว้เมื่อประมวลผลเสร็จ
            </p>
          </>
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
                  {sortedFolders.map((f) => (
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
            {(!folderName || current) && (
              <UploadList
                key={`${current?.id ?? "root"}:${sort}:${JSON.stringify(filters)}`}
                folder={current?.id ?? "root"}
                folders={folders ?? []}
                view={view}
                sort={sort}
                filters={filters}
                refreshKey={refreshKey}
                onChanged={refresh}
              />
            )}
          </>
        )}
      </section>
      {filterOpen && (
        <FilterDialog
          value={filters}
          onClose={() => setFilterOpen(false)}
          onApply={(next) => {
            changeDisplay({ filters: next });
            setFilterOpen(false);
          }}
        />
      )}
      {dialog && <FolderDialog {...dialog} onClose={() => setDialog(null)} onDone={onDialogDone} />}
    </>
  );
}

// ปุ่มไอคอนที่เปิดเมนูให้เลือกได้หนึ่งค่า ไอคอนเปลี่ยนสีเมื่อไม่ได้ใช้ค่าเริ่มต้น
function ChoiceMenu({ label, icon, options, value, defaultValue, onChange, disabled }) {
  const text = `${label}: ${options.find((o) => o.id === value).label}`;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        render={
          <Button variant="ghost" aria-label={text} title={text} className={value !== defaultValue ? "text-brand" : undefined} />
        }
      >
        {icon}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          <DropdownMenuLabel>{label}</DropdownMenuLabel>
          {options.map((o) => (
            <DropdownMenuRadioItem key={o.id} value={o.id} closeOnClick>
              {o.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function FilterDialog({ value, onClose, onApply }) {
  const [draft, setDraft] = useState(value);
  const set = (field) => (next) => setDraft((d) => ({ ...d, [field]: next }));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogTitle>ตัวกรอง</DialogTitle>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onApply(draft);
          }}
          className="flex flex-col gap-4"
        >
          <FieldGroup>
            <FilterRadios name="publish" legend="สถานะการเผยแพร่" options={PUBLISH_OPTIONS} value={draft.publish} onChange={set("publish")} />
            <FilterRadios name="access" legend="การมองเห็น" options={ACCESS_FILTERS} value={draft.access} onChange={set("access")} />
            <FilterRadios
              name="created"
              legend="วันที่สร้าง"
              options={CREATED_OPTIONS}
              value={draft.created}
              onChange={set("created")}
              className="grid-cols-2"
            />
          </FieldGroup>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onApply(NO_FILTERS)}>ล้างตัวกรอง</Button>
            <Button type="submit">ใช้ตัวกรอง</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FilterRadios({ name, legend, options, value, onChange, className }) {
  return (
    <FieldSet>
      <FieldLegend variant="label">{legend}</FieldLegend>
      <RadioGroup aria-label={legend} value={value} onValueChange={onChange} className={className}>
        {options.map((o) => (
          <Field key={o.id} orientation="horizontal" data-disabled={o.disabled}>
            <RadioGroupItem value={o.id} id={`filter-${name}-${o.id || "all"}`} disabled={o.disabled} />
            <FieldLabel htmlFor={`filter-${name}-${o.id || "all"}`} className="font-normal">{o.label}</FieldLabel>
          </Field>
        ))}
      </RadioGroup>
    </FieldSet>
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

const FILE_ERRORS = {
  upload_in_progress: "ไฟล์นี้กำลังประมวลผล กรุณาลองใหม่เมื่อเสร็จแล้ว",
  not_found: "ไม่พบไฟล์นี้แล้ว",
};
const fileErrorText = (err) => FILE_ERRORS[err.message] ?? "กรุณาลองใหม่";

function DeleteFileDialog({ upload, onClose, onDeleted }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const deleteFile = async () => {
    setBusy(true);
    setError("");
    try {
      await deleteUpload(upload.id);
      onDeleted();
    } catch (err) {
      setError(`ลบไฟล์ไม่สำเร็จ ${fileErrorText(err)}`);
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <DialogTitle>ลบไฟล์</DialogTitle>
        <DialogDescription className="wrap-break-word">
          ลบ “{issueLabel(upload)}” ใช่ไหม ไฟล์จะย้ายไปถังขยะ และผู้อ่านจะเปิดเอกสารนี้ไม่ได้อีก
        </DialogDescription>
        {error && <p role="alert" className="text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <DialogClose render={<Button type="button" variant="outline" disabled={busy} />}>ยกเลิก</DialogClose>
          <Button type="button" variant="destructive" disabled={busy} onClick={deleteFile}>ลบไฟล์</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// เมนู ⋮ ของไฟล์: จำกัด/เปิดการเข้าถึง ลบ ย้ายไปโฟลเดอร์อื่น หรือนำออกจากโฟลเดอร์
function FileMenu({ upload, folders, disabled, onMove, onRestrict, onDelete }) {
  const restricted = upload.issueStatus === "unpublished";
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
          <DropdownMenuLabel>ตัวเลือกอื่น</DropdownMenuLabel>
          <DropdownMenuItem disabled={!upload.issueStatus} onClick={() => onRestrict(upload, !restricted)}>
            {restricted ? <UnlockIcon /> : <Lock />}
            <span className="truncate">{restricted ? "เปิดการเข้าถึง" : "จำกัดการเข้าถึง"}</span>
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" disabled={upload.status === "processing"} onClick={() => onDelete(upload)}>
            <Trash2 />
            <span className="truncate">ลบไฟล์</span>
          </DropdownMenuItem>
        </DropdownMenuGroup>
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
function UploadList({ trash = false, folder, folders, view = "list", sort, filters = NO_FILTERS, refreshKey, onChanged }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null); // { items, total }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [deleting, setDeleting] = useState(null); // ไฟล์ที่กำลังยืนยันการลบ
  const [ordering, setOrdering] = useState(null); // ไฟล์ที่กำลังจัดเรียงหน้า

  useEffect(() => {
    let ignore = false; // กันผลของหน้าเก่ามาทับเมื่อกดเปลี่ยนหน้าเร็ว ๆ
    setLoading(true);
    setError(null);
    const { publish, created } = filters; // access ไม่ต้องส่ง: ทุกฉบับเป็นแบบเปิด
    listUploads(page, PAGE_SIZE, { trash, folder, sort, publish, createdFrom: createdFromOf(created) })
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
  }, [page, trash, folder, sort, filters, refreshKey]);

  const runAction = async (action, failText) => {
    setBusy(true);
    setActionError("");
    try {
      await action();
    } catch (err) {
      setActionError(`${failText} ${fileErrorText(err)}`);
    } finally {
      setBusy(false);
      onChanged(); // โหลดรายการและจำนวนไฟล์ในโฟลเดอร์ใหม่
    }
  };
  const move = (id, target) => runAction(() => moveUpload(id, target), "ย้ายไฟล์ไม่สำเร็จ");
  const restoreFile = (upload) => runAction(() => restoreUpload(upload.id), "กู้คืนไฟล์ไม่สำเร็จ");
  // จำกัด = ถอนการเผยแพร่ ผู้อ่านเปิดไม่ได้จนกว่าจะเปิดการเข้าถึงอีกครั้ง
  const restrictFile = (upload, restricted) =>
    runAction(
      () => updateIssue(upload.issueId, { status: restricted ? "unpublished" : "ready" }),
      "เปลี่ยนการเข้าถึงไม่สำเร็จ"
    );

  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));

  return (
    <div className="mx-auto w-full max-w-7xl">
      {actionError && (
        <Alert variant="destructive" className="mb-2">
          <AlertTitle>{actionError}</AlertTitle>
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
        <p className="flex justify-center text-brand/60">{trash ? "ไม่มีไฟล์ที่ถูกลบ" : hasFilters(filters) ? "ไม่มีไฟล์ที่ตรงกับตัวกรอง" : folder !== "root" ? "ยังไม่มีไฟล์ในโฟลเดอร์นี้" : folders.length > 0 ? "ไม่มีไฟล์นอกโฟลเดอร์" : "ยังไม่มีไฟล์ที่คุณอัปโหลด"}</p>
      ) : view === "grid" ? (
        <div
          aria-busy={loading}
          className={`grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 ${loading ? "opacity-60" : ""}`}
        >
          {data.items.map((u) => (
            <Card key={u.id} className="relative gap-3 px-3 py-3 has-[>img:first-child]:pt-3 *:[img:first-child]:rounded-sm transition-colors hover:bg-brand/5">
              {u.coverThumbUrl ? (
                <img
                  src={u.coverThumbUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="aspect-7/9 w-full rounded-sm border bg-white object-cover object-top"
                />
              ) : (
                <div className="flex aspect-7/9 w-full items-center justify-center rounded-sm bg-muted text-muted-foreground">
                  <FileText />
                </div>
              )}
              <div className="flex items-start gap-1">
                <div className="min-w-0 flex-1">
                  <CardTitle className="truncate" title={issueLabel(u)}><CardLink upload={u} /></CardTitle>
                  <CardDescription>{formatDateTime(u.createdAt)}</CardDescription>
                  {u.status === "failed" && u.error && (
                    <CardDescription className="line-clamp-2 text-destructive" title={u.error}>{u.error}</CardDescription>
                  )}
                </div>
                <div className="relative z-10">
                  <FileMenu upload={u} folders={folders} disabled={busy} onMove={move} onRestrict={restrictFile} onDelete={setDeleting} />
                </div>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <div aria-busy={loading} className={`flex flex-col gap-2 ${loading ? "opacity-60" : ""}`}>
          {data.items.map((u) => (
            <Card key={u.id} className={`relative flex-row items-center gap-4 px-4 has-[>img:first-child]:pt-(--card-spacing) *:[img:first-child]:rounded-sm ${trash ? "" : "transition-colors hover:bg-brand/5"}`}>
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
                <CardTitle className="truncate">{trash ? issueLabel(u) : <CardLink upload={u} />}</CardTitle>
                <CardDescription>สร้างเมื่อ {formatDateTime(u.createdAt)}</CardDescription>
                {u.issueStatus === "unpublished" ? (
                  <Badge className="bg-muted text-muted-foreground">
                    <Lock />
                    จำกัดการเข้าถึง
                  </Badge>
                ) : (
                  <Badge className="bg-brand/30 text-brand">
                    <UnlockIcon />
                    การเข้าถึงแบบเปิด
                  </Badge>
                )}
                {u.status === "failed" && u.error && (
                  <CardDescription className="text-destructive">{u.error}</CardDescription>
                )}
              </CardHeader>
              <CardContent className="flex items-center">
                {trash && (
                  <Button
                    variant="ghost"
                    disabled={busy || loading}
                    aria-label={`กู้คืน ${issueLabel(u)}`}
                    onClick={() => restoreFile(u)}
                  >
                    <RotateCcw />กู้คืน
                  </Button>
                )}
                {!trash && <CardAction className="relative z-10 flex items-center">
                  <Button variant="ghost" nativeButton={false} render={<EditLink upload={u} />}><Bolt />ปรับแต่ง</Button>
                  <Button
                    variant="ghost"
                    aria-haspopup="dialog"
                    disabled={!u.pageCount}
                    onClick={() => setOrdering(u)}
                  >
                    <Pencil />แก้ไขหน้า
                  </Button>
                  <Button variant="ghost"><ArrowDownToLine />ดาวน์โหลด</Button>
                  <Button variant="ghost"><Share2 />แชร์</Button>
                  <Button variant="ghost" disabled><ChartPie />สถิติ</Button>
                  <FileMenu upload={u} folders={folders} disabled={busy} onMove={move} onRestrict={restrictFile} onDelete={setDeleting} />
                </CardAction>}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <ListPagination className="mt-2" page={page} totalPages={totalPages} onChange={setPage} disabled={loading} />
      {deleting && (
        <DeleteFileDialog
          upload={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            onChanged();
          }}
        />
      )}
      {ordering && (
        <PageOrderDialog
          upload={ordering}
          onClose={() => setOrdering(null)}
          onSaved={() => {
            setOrdering(null);
            onChanged(); // หน้าแรกอาจเปลี่ยน ภาพปกจึงต้องโหลดใหม่
          }}
        />
      )}
    </div>
  );
}