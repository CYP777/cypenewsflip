import { SECTIONS } from "@/components/admin/sections";
import BookInfoForm from "./BookInfoForm";
import DesignPanel from "./design/DesignPanel";
import MonetizePanel from "./monetize/MonetizePanel";
import SharePanel from "./share/SharePanel";
import ThemePanel from "./theme/ThemePanel";
import VisionPanel from "./vision/VisionPanel";

const LABELS = Object.fromEntries(SECTIONS.flatMap((s) => [s, ...(s.children ?? [])]).map((s) => [s.id, s.label]));

export default function EditorPanel({ section, form, setField, banners, slug, titleRequired, disabled }) {
  return (
    <section className="w-80 shrink-0 overflow-y-auto rounded-2xl border border-brand/40 p-6">
      <h1 className="mb-5 text-xl font-medium">{LABELS[section]}</h1>
      {section === "info" ? (
        <BookInfoForm
          form={form}
          set={(key) => (e) => setField(key, e.target.value)}
          setField={setField}
          titleRequired={titleRequired}
          disabled={disabled}
        />
      ) : section === "design" ? (
        <DesignPanel design={form} setDesignField={setField} disabled={disabled} />
      ) : section === "theme" ? (
        <ThemePanel design={form} setDesignField={setField} disabled={disabled} />
      ) : section === "share" ? (
        <SharePanel slug={slug} />
      ) : section === "revenue" ? (
        <MonetizePanel banners={banners} disabled={disabled} />
      ) : section === "visibility" ? (
        <VisionPanel value={form} onChange={setField} disabled={disabled} />
      ) : (
        <p className="text-sm text-muted-foreground text-center">ส่วนนี้ยังไม่พร้อมใช้งาน</p>
      )}
    </section>
  );
}
