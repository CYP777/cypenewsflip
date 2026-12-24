import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router";
import EditorSidebar from "@/components/admin/EditorSidebar";
import { SECTIONS } from "@/components/admin/sections";
import Flipbook from "@/components/Flipbook";
import { Alert, AlertDescription } from "@/components/reui/alert";
import { Loading } from "@/components/Status";
import { Button } from "@/components/ui/button";
import { getUpload, getUploadPageUrl, listUploads, updateUpload } from "@/api";
import { useFetch } from "@/hooks/use-fetch";
import { DEFAULT_TOOLBAR_POSITION } from "@/lib/flipbookTheme";
import { editPath } from "@/lib/issue";
import { cn } from "@/lib/utils";
import BookInfoForm from "./BookInfoForm";
import DeviceToggle from "./device/DeviceToggle";
import { DEVICES } from "./device/devices";
import SharePanel from "./share/SharePanel";
import ThemePanel from "./theme/ThemePanel";

// แสดงเฉพาะส่วนที่ backend เก็บค่าให้แล้ว ส่วนอื่นของหน้าสร้างยังบันทึกไม่ได้
const EDITABLE = new Set(["info", "theme", "share"]);
const EDIT_SECTIONS = SECTIONS.flatMap((s) => {
  if (!s.children) return EDITABLE.has(s.id) ? [s] : [];
  const children = s.children.filter((c) => EDITABLE.has(c.id));
  return children.length ? [{ ...s, children }] : [];
});
const LABELS = Object.fromEntries(EDIT_SECTIONS.flatMap((s) => [s, ...(s.children ?? [])]).map((s) => [s.id, s.label]));

const OBJECT_ID = /^[0-9a-f]{24}$/i;

const ERRORS = {
  invalid_title: "กรุณากรอกชื่อหนังสือ ไม่เกิน 200 ตัวอักษร",
  upload_in_progress: "ไฟล์กำลังประมวลผลอยู่ รอให้เสร็จแล้วบันทึกอีกครั้ง",
  not_found: "ไม่พบไฟล์นี้แล้ว",
};

// URL เป็นชื่อไฟล์ (/admin/edit/<ชื่อ>) ซึ่งซ้ำกันได้ ตัวระบุจริงคือ id ใน location.state
// เปิดจากลิงก์ตรงไม่มี state จึงต้องหา id จากชื่อก่อน
export default function EditFlip() {
  const { name } = useParams();
  const { state } = useLocation();
  return state?.id ? <LoadUpload id={state.id} /> : <FindByName key={name} name={name} />;
}

function FindByName({ name }) {
  const { state } = useLocation();
  const { data, error } = useFetch(name, () => listUploads(1, 50, { title: name }));

  if (error) return <Message>โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่</Message>;
  if (!data) return <Loading />;
  // ไม่มีชื่อนี้: อาจเป็นลิงก์แบบเดิมที่ใช้ id
  if (data.items.length === 0)
    return OBJECT_ID.test(name) ? <Navigate to={editPath({ id: name })} replace state={{ ...state, id: name }} /> : <Message>ไม่พบไฟล์นี้ หรือไฟล์ไม่ใช่ของคุณ</Message>;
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
  const { data: upload, error } = useFetch(id, () => getUpload(id));

  if (error?.status === 404 || error?.status === 400)
    return <Message>ไม่พบไฟล์นี้ หรือไฟล์ไม่ใช่ของคุณ</Message>;
  if (error) return <Message>โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่</Message>;
  if (!upload) return <Loading />;
  return <Editor key={upload.id} upload={upload} />;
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

const toForm = (u) => ({
  title: u.issueTitle ?? "",
  category: u.category ?? "",
  toolbar_position_mobile: u.toolbarPosition?.mobile ?? DEFAULT_TOOLBAR_POSITION,
  toolbar_position_desktop: u.toolbarPosition?.desktop ?? DEFAULT_TOOLBAR_POSITION,
});

const AUTOSAVE_DELAY = 1000;

// ช่องที่แก้แล้วยังไม่ได้บันทึก (ชื่อว่างบันทึกไม่ได้ รอจนกรอก)
const unsavedKeys = (form, saved) =>
  Object.keys(form).filter((k) => form[k] !== saved[k] && (k !== "title" || form.title.trim()));

const toChanges = (form, keys) => ({
  ...(keys.includes("title") && { issueTitle: form.title }),
  ...(keys.includes("category") && { category: form.category }),
  ...(keys.some((k) => k.startsWith("toolbar_position")) && {
    settings: { toolbarPosition: { mobile: form.toolbar_position_mobile, desktop: form.toolbar_position_desktop } },
  }),
});

function Editor({ upload }) {
  const navigate = useNavigate();
  const { state } = useLocation();
  const [device, setDevice] = useState("desktop");
  const [section, setSection] = useState("info");
  const [saved, setSaved] = useState(() => toForm(upload));
  const [form, setForm] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [failedForm, setFailedForm] = useState(null); // บันทึกไม่สำเร็จ: ไม่ลองซ้ำเองจนกว่าจะแก้ค่าหรือกดลองใหม่

  const setField = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const dirty = Object.keys(form).some((k) => form[k] !== saved[k]);
  const toolbarPosition = { mobile: form.toolbar_position_mobile, desktop: form.toolbar_position_desktop };

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const pending = unsavedKeys(form, saved);
  const titleMissing = form.title !== saved.title && !form.title.trim();
  const shouldSave = pending.length > 0 && !busy && failedForm !== form;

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

  const status = titleMissing ? "กรุณากรอกชื่อหนังสือ" : error ? "" : dirty ? "กำลังบันทึก…" : "บันทึกแล้ว";

  return (
    <div className="flex h-dvh gap-5 bg-background p-4">
      <EditorSidebar active={section} onSelect={setSection} sections={EDIT_SECTIONS} />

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
          <section className="w-80 shrink-0 overflow-y-auto rounded-2xl border border-brand/40 p-6">
            <h2 className="mb-5 text-xl font-medium">{LABELS[section]}</h2>
            {section === "info" ? (
              <BookInfoForm
                form={form}
                set={(key) => (e) => setField(key, e.target.value)}
                setField={setField}
                showDetails={false}
                titleRequired
              />
            ) : section === "theme" ? (
              <ThemePanel design={form} setDesignField={setField} />
            ) : (
              <SharePanel slug={upload.slug} />
            )}
          </section>

          {/* ตัดขอบ: หน้าว่างคู่กับปกล้นออกจากกล่องของ Flipbook ไปทับแผงข้าง ๆ ได้ */}
          <div className={cn("mx-auto min-w-0 flex-1 overflow-hidden", DEVICES.find((d) => d.id === device).width)}>
            {upload.pages.length > 0 ? (
              <Flipbook
                key={device}
                device={device}
                issueId={upload.id}
                issueDate={upload.issueDate}
                pages={upload.pages}
                viewer={upload.viewer}
                toolbarPosition={toolbarPosition}
                getPageUrl={getUploadPageUrl}
              />
            ) : (
              <p className="grid h-full place-items-center rounded-2xl bg-muted p-6 text-center text-muted-foreground">
                {upload.status === "failed"
                  ? `ประมวลผลไม่สำเร็จ${upload.error ? `: ${upload.error}` : ""}`
                  : "ไฟล์กำลังประมวลผล ตัวอย่างจะแสดงเมื่อเสร็จแล้ว"}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
