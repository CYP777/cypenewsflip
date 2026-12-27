import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router";
import { LoadFailed } from "@/components/admin/LoadFailed";
import EditorSidebar from "@/components/admin/EditorSidebar";
import Flipbook from "@/components/Flipbook";
import { Alert, AlertDescription } from "@/components/reui/alert";
import { Loading } from "@/components/Status";
import { Button } from "@/components/ui/button";
import { getUpload, getUploadPage, listUploads, updateUpload } from "@/api";
import { useFetch } from "@/hooks/use-fetch";
import { editPath } from "@/lib/issue";
import { loadSourcePreview } from "@/lib/sourcePreview";
import { cn } from "@/lib/utils";
import DeviceToggle from "./device/DeviceToggle";
import { DEVICES } from "./device/devices";
import { toChanges, toForm, toolbarPositionOf } from "./editorForm";
import EditorPanel from "./EditorPanel";
import { useBanners } from "./monetize/MonetizeSections";
import PanelToggle from "./PanelToggle";

const OBJECT_ID = /^[0-9a-f]{24}$/i;

const ERRORS = {
  invalid_title: "กรุณากรอกชื่อหนังสือ ไม่เกิน 200 ตัวอักษร",
  not_found: "ไม่พบไฟล์นี้แล้ว",
};

export default function EditFlip() {
  const { name } = useParams();
  const { state } = useLocation();
  return state?.id ? <LoadUpload id={state.id} /> : <FindByName key={name} name={name} />;
}

function FindByName({ name }) {
  const { state } = useLocation();
  const { data, error, retry } = useFetch(name, () => listUploads(1, 50, { title: name }));

  if (error) return <Message><LoadFailed title="โหลดข้อมูลไม่สำเร็จ" onRetry={retry} /></Message>;
  if (!data) return <Loading />;
  if (data.items.length === 0)
    return OBJECT_ID.test(name) ? <Navigate to={editPath({ id: name })} replace state={{ ...state, id: name }} /> : <Message>ไม่พบไฟล์นี้</Message>;
  if (data.items.length === 1)
    return <Navigate to={editPath(data.items[0])} replace state={{ ...state, id: data.items[0].id }} />;
  return (
    <Message>
      <p>มีหลายไฟล์ชื่อ “{name}” เลือกไฟล์ที่ต้องการแก้ไข</p>
      <div className="mt-3 flex flex-col gap-2">
        {data.items.map((u) => (
          <Link key={u.id} to={editPath(u)} replace state={{ ...state, id: u.id }} className="text-brand underline">
            สร้างเมื่อ {new Date(u.createdAt).toLocaleString("th-TH")}
            {u.pageCount ? ` · ${u.pageCount} หน้า` : ""}
          </Link>
        ))}
      </div>
    </Message>
  );
}

function LoadUpload({ id }) {
  const { data: upload, error, retry } = useFetch(id, () => getUpload(id));

  if (error?.status === 404 || error?.status === 400)
    return <Message>ไม่พบไฟล์นี้</Message>;
  if (error) return <Message><LoadFailed title="โหลดข้อมูลไม่สำเร็จ" onRetry={retry} /></Message>;
  if (!upload) return <Loading />;
  return <LiveEditor key={upload.id} initial={upload} />;
}

const POLL_INTERVAL = 5000;

// ไฟล์ที่ยังประมวลผลไม่เสร็จ: ถามสถานะเป็นระยะ ตัวอย่างจะขึ้นเองเมื่อเสร็จ
function LiveEditor({ initial }) {
  const [upload, setUpload] = useState(initial);
  const active = upload.status === "queued" || upload.status === "processing";

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer;
    const poll = async () => {
      const next = await getUpload(initial.id).catch(() => null); // ถามไม่สำเร็จ: ลองใหม่รอบหน้า
      if (stopped) return;
      // สถานะเดิมไม่ต้องอัปเดต (signed URL ใหม่ทุกครั้งจะทำให้ Flipbook สร้างใหม่ทั้งเล่ม)
      if (next) setUpload((prev) => (prev.status === next.status ? prev : next));
      timer = setTimeout(poll, POLL_INTERVAL);
    };
    timer = setTimeout(poll, POLL_INTERVAL);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [active, initial.id]);

  return <Editor upload={upload} onProcessing={() => setUpload((prev) => ({ ...prev, status: "processing" }))} />;
}

function useBack() {
  const navigate = useNavigate();
  const { state } = useLocation();
  return () => navigate(state?.from ?? "/admin/folder");
}

function Message({ children }) {
  const back = useBack();
  return (
    <div role="alert" className="flex flex-col items-center gap-3 p-6 text-center">
      <div>{children}</div>
      <Button variant="outline" onClick={back}>กลับไปหน้าไฟล์</Button>
    </div>
  );
}

const AUTOSAVE_DELAY = 1000;

// ช่องที่แก้แล้วยังไม่ได้บันทึก (ชื่อว่างบันทึกไม่ได้ รอจนกรอก)
const unsavedKeys = (form, saved) =>
  Object.keys(form).filter((k) => form[k] !== saved[k] && (k !== "title" || form.title.trim()));

// onProcessing: backend แจ้งว่า worker เริ่มทำแล้ว (สถานะในหน้านี้ยังเก่า)
function Editor({ upload, onProcessing }) {
  const navigate = useNavigate();
  const { state } = useLocation();
  const [device, setDevice] = useState("desktop");
  const [section, setSection] = useState("info");
  const [panelOpen, setPanelOpen] = useState(true);
  const banners = useBanners();
  const [saved, setSaved] = useState(() => toForm(upload));
  const [form, setForm] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [failedForm, setFailedForm] = useState(null); // บันทึกไม่สำเร็จ: ไม่ลองซ้ำเองจนกว่าจะแก้ค่าหรือกดลองใหม่

  const setField = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const dirty = Object.keys(form).some((k) => form[k] !== saved[k]);
  const toolbarPosition = toolbarPositionOf(form);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const pending = unsavedKeys(form, saved);
  const titleMissing = form.title !== saved.title && !form.title.trim();
  // worker เขียนทับค่าตอนจบ backend จึงไม่รับการแก้ระหว่างประมวลผล: เก็บไว้ก่อนแล้วบันทึกเองเมื่อเสร็จ
  const processing = upload.status === "processing";
  const shouldSave = pending.length > 0 && !busy && !processing && failedForm !== form;

  const latest = useRef(null);
  const request = useRef(Promise.resolve());
  const mounted = useRef(false);

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      request.current = updateUpload(upload.id, toChanges(form, pending));
      const res = await request.current;
      if (!mounted.current) return;
      setSaved((prev) => ({ ...prev, ...Object.fromEntries(pending.map((k) => [k, form[k]])) }));
      // ชื่อเปลี่ยน URL ต้องเปลี่ยนตาม (id เดิม จึงไม่โหลดหน้าใหม่)
      if (pending.includes("title")) navigate(editPath(res), { replace: true, state: { ...state, id: upload.id } });
    } catch (e) {
      if (e.message === "upload_in_progress") return onProcessing();
      setFailedForm(form);
      setError(ERRORS[e.message] ?? "บันทึกไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    latest.current = { form, saved, save };
  });

  // บันทึกอัตโนมัติเมื่อหยุดแก้ครู่หนึ่ง ทีละคำขอ (แก้ระหว่างบันทึก = บันทึกต่อเมื่อคำขอเดิมจบ)
  useEffect(() => {
    if (!shouldSave) return;
    const timer = setTimeout(() => latest.current.save(), AUTOSAVE_DELAY);
    return () => clearTimeout(timer);
  }, [form, shouldSave]);

  // ออกจากหน้าก่อนครบเวลา: ส่งค่าที่ค้างอยู่ ต่อจากคำขอที่ยังไม่จบ
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const { form: f, saved: s } = latest.current;
      const keys = unsavedKeys(f, s);
      if (keys.length === 0) return;
      const send = () => updateUpload(upload.id, toChanges(f, keys));
      request.current.then(send, send).catch(() => {});
    };
  }, [upload.id]);

  const status = titleMissing ? "กรุณากรอกชื่อหนังสือ" : error ? "" : dirty ? (processing ? "จะบันทึกเมื่อประมวลผลเสร็จ" : "กำลังบันทึก…") : "บันทึกแล้ว";

  return (
    <div className="flex h-dvh gap-5 bg-background p-4">
      <EditorSidebar active={section} onSelect={setSection} />

      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <div className="relative flex items-center justify-center">
          <DeviceToggle value={device} onChange={setDevice} />
          <p aria-live="polite" className="absolute right-0 text-xs text-muted-foreground">
            {status}
          </p>
        </div>
        {error && (
          <Alert variant="destructive">
            <AlertDescription className="flex items-center justify-between gap-3">
              {error}
              <Button variant="outline" size="sm" disabled={busy} onClick={save}>
                ลองใหม่
              </Button>
            </AlertDescription>
          </Alert>
        )}

        <div className="flex min-h-0 flex-1 gap-5">
          {panelOpen && (
            <EditorPanel
              section={section}
              form={form}
              setField={setField}
              banners={banners}
              slug={upload.slug}
              titleRequired={!upload.fromDrive} // ฉบับจาก Drive ไม่มีชื่อได้ แสดงเป็นวันที่ฉบับแทน
            />
          )}

          <div className="relative min-w-0 flex-1">
            <PanelToggle open={panelOpen} onToggle={() => setPanelOpen((o) => !o)} />
            <div className={cn("mx-auto h-full overflow-hidden", DEVICES.find((d) => d.id === device).width)}>
              {upload.pages.length === 0 && upload.status !== "failed" ? (
                <SourcePreview upload={upload} device={device} toolbarPosition={toolbarPosition} design={form} />
              ) : upload.pages.length > 0 ? (
                <Flipbook
                  key={`${device}:${upload.version}`}
                  device={device}
                  issueId={upload.id}
                  issueDate={upload.issueDate}
                  pages={upload.pages}
                  viewer={upload.viewer}
                  toolbarPosition={toolbarPosition}
                  design={form}
                  shareUrl={upload.slug && `${location.origin}/issues/${upload.slug}`}
                  getPage={getUploadPage}
                />
              ) : (
                <PreviewMessage>ประมวลผลไม่สำเร็จ {upload.error ? `: ${upload.error}` : ""}</PreviewMessage>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function PreviewMessage({ children }) {
  return (
    <p className="grid h-full place-items-center rounded-2xl bg-muted p-6 text-center text-muted-foreground">{children}</p>
  );
}

// ตัวอย่างจากไฟล์ต้นฉบับระหว่างรอ worker (แปลงเสร็จแล้วหน้านี้เปลี่ยนไปใช้ภาพจริงเอง)
function SourcePreview({ upload, device, toolbarPosition, design }) {
  const [sources] = useState(upload.sources);
  const [preview, setPreview] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let loaded;
    loadSourcePreview(upload.id, sources)
      .then((p) => {
        if (cancelled) return p.destroy();
        loaded = p;
        setPreview(p);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      loaded?.destroy();
    };
  }, [upload.id, sources]);

  if (failed) return <PreviewMessage>แสดงตัวอย่างจากไฟล์ต้นฉบับไม่ได้ ตัวอย่างจะขึ้นเมื่อประมวลผลเสร็จ</PreviewMessage>;
  if (!preview) return <PreviewMessage>กำลังโหลดตัวอย่าง…</PreviewMessage>;
  return (
    <Flipbook
      key={device}
      device={device}
      issueId={upload.id}
      issueDate={upload.issueDate}
      pages={preview.pages}
      viewer={upload.viewer}
      toolbarPosition={toolbarPosition}
      design={design}
      getPage={preview.getPage}
    />
  );
}
