import { useState } from "react";
import { useNavigate } from "react-router";
import EditorSidebar from "@/components/admin/EditorSidebar";
import { mergeUpload } from "@/api";
import { editPath } from "@/lib/issue";
import DeviceToggle from "./device/DeviceToggle";
import { DEVICES } from "./device/devices";
import { DEFAULT_FORM, toChanges } from "./editorForm";
import EditorPanel from "./EditorPanel";
import { useBanners } from "./monetize/MonetizeSections";
import PanelToggle from "./PanelToggle";
import UploadArea from "./UploadArea";
import { errorText, useUploadQueue } from "./useUploadQueue";

export default function CreateFlip() {
  const navigate = useNavigate();
  const [section, setSection] = useState("info");
  const [panelOpen, setPanelOpen] = useState(true);
  const [device, setDevice] = useState("mobile");
  const [form, setForm] = useState(DEFAULT_FORM);
  const queue = useUploadQueue();
  const banners = useBanners();
  const [merging, setMerging] = useState(false);
  const [mergeError, setMergeError] = useState("");

  const setField = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const merge = async () => {
    if (queue.blocker || merging) return;
    setMergeError("");
    setMerging(true);
    try {
      const created = await mergeUpload({
        // ชื่อว่างได้: backend ใช้ชื่อไฟล์แรกเป็นชื่อหนังสือ
        ...toChanges(form),
        files: queue.files,
      });
      // สร้างแล้ว: ไปแก้ต่อในหน้าแก้ไขซึ่งบันทึกอัตโนมัติ (replace กันย้อนกลับมารวมซ้ำ)
      navigate(editPath(created), { replace: true, state: { id: created.id } });
    } catch (e) {
      setMergeError(errorText(e, "รวมไฟล์ไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setMerging(false);
    }
  };

  return (
    <div className="flex h-dvh gap-5 bg-background p-4">
      <EditorSidebar active={section} onSelect={setSection} />

      <div className="flex min-w-0 flex-1 flex-col gap-6">
        <DeviceToggle value={device} onChange={setDevice} />

        <div className="flex min-h-0 flex-1 gap-5">
          {panelOpen && (
            <EditorPanel
              section={section}
              form={form}
              setField={setField}
              banners={banners}
              disabled={merging}
            />
          )}

          <div className="relative min-w-0 flex-1">
            <PanelToggle open={panelOpen} onToggle={() => setPanelOpen((o) => !o)} />
            <UploadArea
              queue={queue}
              disabled={merging}
              deviceWidth={DEVICES.find((d) => d.id === device).width}
              merge={{
                label: "รวมไฟล์และแปลงเป็น Flipbook",
                onClick: merge,
                busy: merging,
                error: mergeError,
              }}
              onBack={() => navigate("/admin")}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
