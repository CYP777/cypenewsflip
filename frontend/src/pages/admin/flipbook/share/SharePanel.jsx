import { useState } from "react";
import TabsToggle from "../TabsToggle";
import { EmbedSection, SocialSection } from "./ShareSections";

const TABS = [
  { id: "social", label: "แชร์บนโซเชียล", Section: SocialSection },
  { id: "website", label: "ฝังบนเว็บไซต์", Section: EmbedSection },
];

// slug = ส่วนท้าย URL ของเอกสาร (วันที่ หรือ code เช่น magazine-0001)
// ยังไม่มีก่อนเผยแพร่ (ตอนนั้นปุ่มแชร์/คัดลอกจะปิดไว้)
export default function SharePanel({ slug }) {
  const path = slug ? encodeURIComponent(slug) : null;
  const link = path && `${location.origin}/issues/${path}`;
  const embedUrl = path && `${location.origin}/embed/${path}`;
  const [tab, setTab] = useState(TABS[0].id);
  const { Section } = TABS.find((t) => t.id === tab);

  return (
    <div className="flex flex-col gap-5">
      <TabsToggle
        tabs={TABS}
        value={tab}
        onChange={setTab}
        label="ช่องทางการแชร์"
        idPrefix="share"
      />
      <div
        id={`share-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`share-tab-${tab}`}
        className="flex flex-col gap-8"
      >
        <Section link={link} embedUrl={embedUrl} />
      </div>
    </div>
  );
}
