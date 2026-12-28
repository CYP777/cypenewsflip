import { useState } from "react";
import { Link, useLocation } from "react-router";
import { ArrowDownToLine, CalendarClock, EllipsisVertical, FileUp, Folder as FolderIcon, FolderOutput, ImageDown, KeyRound, Lock, RefreshCw, Trash2, UnlockIcon } from "lucide-react";
import { deleteUpload, updateIssue } from "@/api";
import { Badge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import { CardDescription } from "@/components/ui/card";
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
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { ACCESS_OPTIONS } from "@/lib/access";
import { formatDateTime, toLocalInput } from "@/lib/date";
import { editPath, isOwnUpload, issueLabel } from "@/lib/issue";
import SharePanel from "../flipbook/share/SharePanel";
import { fileErrorText } from "./useFileActions";

export function EditLink({ upload, ...props }) {
  const { pathname, search } = useLocation();
  return <Link to={editPath(upload)} state={{ id: upload.id, from: pathname + search }} {...props} />;
}

export function CardLink({ upload }) {
  return (
    <EditLink
      upload={upload}
      className="outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-brand/50 focus-visible:after:ring-inset"
    >
      {issueLabel(upload)}
    </EditLink>
  );
}

// สถานะการเข้าถึงของฉบับ (unpublished = ถอนการเผยแพร่) access = การมองเห็น (lib/access.js)
export function AccessBadge({ status, access }) {
  return status === "unpublished" ? (
    <Badge className="bg-muted text-muted-foreground">
      <Lock />
      จำกัดการเข้าถึง
    </Badge>
  ) : (
    <Badge className="bg-brand/30 text-brand">
      {access === "open" ? <UnlockIcon /> : <KeyRound />}
      {ACCESS_OPTIONS.find((o) => o.id === access)?.label}
    </Badge>
  );
}

// กำลังรอหรือกำลังประมวลผลอยู่ (งานอัปโหลด หรือฉบับจาก Drive ที่สั่งประมวลผลใหม่)
const isPending = (file) => file.reprocessPending || ["queued", "processing"].includes(file.status);
const isScheduled = (file) => file.issueStatus === "ready" && new Date(file.publishAt) > new Date();

// บอกเมื่อไฟล์ยังไม่ถึงเวลาเผยแพร่ หรือยังประมวลผลไม่เสร็จ
export function FileNotes({ file }) {
  return (
    <>
      {isScheduled(file) && <CardDescription>เผยแพร่ {formatDateTime(file.publishAt)}</CardDescription>}
      {isPending(file) && <CardDescription>{file.status === "processing" ? "กำลังประมวลผล" : "รอประมวลผล"}</CardDescription>}
    </>
  );
}

export function ScheduleDialog({ file, onClose, onSaved }) {
  const [value, setValue] = useState(() => toLocalInput(file.publishAt));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const publishAt = new Date(value).toISOString();
      await updateIssue(file.issueId, { publishAt });
      toast.success("ตั้งเวลาเผยแพร่แล้ว", { description: `${issueLabel(file)} · ${formatDateTime(publishAt)}` });
      onSaved();
    } catch (err) {
      setError(`ตั้งเวลาไม่สำเร็จ ${fileErrorText(err)}`);
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <DialogTitle>ตั้งเวลาเผยแพร่</DialogTitle>
        <DialogDescription className="wrap-break-word">{issueLabel(file)}</DialogDescription>
        <form onSubmit={save} className="flex flex-col gap-4">
          <Field>
            <FieldLabel htmlFor="publish-at">วันและเวลา</FieldLabel>
            <Input
              id="publish-at"
              type="datetime-local"
              required
              aria-describedby="publish-at-hint"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
            <FieldDescription id="publish-at-hint">
              {file.issueStatus === "unpublished"
                ? "ไฟล์นี้จำกัดการเข้าถึงอยู่ ผู้อ่านจะเปิดได้เมื่อถึงเวลาและเปิดการเข้าถึงแล้ว"
                : "ผู้อ่านจะเปิดไฟล์นี้ไม่ได้จนกว่าจะถึงเวลา ถ้าเลือกเวลาที่ผ่านมาแล้วจะเปิดได้ทันที"}
            </FieldDescription>
          </Field>
          {error && <p role="alert" className="text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <DialogClose render={<Button type="button" variant="outline" disabled={busy} />}>ยกเลิก</DialogClose>
            <Button type="submit" disabled={busy}>บันทึก</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteFileDialog({ upload, onClose, onDeleted }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const deleteFile = async () => {
    setBusy(true);
    setError("");
    try {
      await deleteUpload(upload.id);
      toast.success("ย้ายไฟล์ไปถังขยะแล้ว", { description: issueLabel(upload) });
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

// เมนู ⋮ ของไฟล์ (ลบได้เฉพาะไฟล์ที่ตัวเองอัปโหลด): จำกัด/เปิดการเข้าถึง ตั้งเวลาเผยแพร่ แทนที่ไฟล์ ประมวลผลใหม่ ดาวน์โหลดปก ลบ ย้ายไปโฟลเดอร์อื่น หรือนำออกจากโฟลเดอร์
export function FileMenu({ upload, folders = [], disabled, onMove, onRestrict, onSchedule, onReprocess, onReplace, onDownloadCover, onDelete }) {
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
          <DropdownMenuItem disabled={!upload.issueStatus || upload.status === "processing"} onClick={() => onSchedule(upload)}>
            <CalendarClock />
            <span className="truncate">ตั้งเวลาเผยแพร่</span>
          </DropdownMenuItem>
          <DropdownMenuItem disabled={isPending(upload)} onClick={() => onReplace(upload)}>
            <FileUp />
            <span className="truncate">แทนที่ไฟล์</span>
          </DropdownMenuItem>
          <DropdownMenuItem disabled={isPending(upload)} onClick={() => onReprocess(upload)}>
            <RefreshCw />
            <span className="truncate">ประมวลผลใหม่</span>
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!upload.issueStatus} onClick={() => onDownloadCover(upload)}>
            <ImageDown />
            <span className="truncate">ดาวน์โหลดปก</span>
          </DropdownMenuItem>
          {isOwnUpload(upload) && (
            <DropdownMenuItem variant="destructive" disabled={upload.status === "processing"} onClick={() => onDelete(upload)}>
              <Trash2 />
              <span className="truncate">ลบไฟล์</span>
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
        <DropdownMenuGroup>
          <DropdownMenuLabel>ย้ายไปโฟลเดอร์</DropdownMenuLabel>
          {targets.map((f) => (
            <DropdownMenuItem key={f.id} onClick={() => onMove(upload, f.id)}>
              <FolderIcon />
              <span className="truncate">{f.name}</span>
            </DropdownMenuItem>
          ))}
          {targets.length === 0 && <DropdownMenuItem disabled>ยังไม่มีโฟลเดอร์อื่น</DropdownMenuItem>}
        </DropdownMenuGroup>
        {upload.folderId && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onMove(upload, null)}>
              <FolderOutput />
              นำออกจากโฟลเดอร์
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ดาวน์โหลด PDF รวมทุกหน้า downloadingId = ไฟล์ที่กำลังเตรียมอยู่
export function DownloadButton({ upload, downloadingId, onDownload }) {
  const preparing = downloadingId === upload.id;
  return (
    <Button variant="ghost" disabled={downloadingId !== null} aria-busy={preparing} onClick={() => onDownload(upload)}>
      <ArrowDownToLine />{preparing ? "กำลังเตรียม…" : "ดาวน์โหลด"}
    </Button>
  );
}

export function ShareDialog({ issue, onClose }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="truncate">แชร์: {issueLabel(issue)}</DialogTitle>
        <SharePanel slug={issue.slug} />
      </DialogContent>
    </Dialog>
  );
}
