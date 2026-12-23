import { useState } from "react";
import TabsToggle from "../TabsToggle";
import { DesktopSection, MobileSection } from "./ThemeSections";

const TABS = [
  { id: "mobile", label: "บนมือถือ/แท็บเล็ต", Section: MobileSection },
  { id: "desktop", label: "บนพีซี", Section: DesktopSection },
];

// แผง "ธีม": เลือกรูปแบบการจัดวางแถบเครื่องมือกับเล่ม Flipbook แยกตามหน้าจอ
export default function ThemePanel({ design, setDesignField, disabled }) {
  const [tab, setTab] = useState(TABS[0].id);
  const { Section } = TABS.find((t) => t.id === tab);

  return (
    <div className="flex flex-col gap-5">
      <TabsToggle
        tabs={TABS}
        value={tab}
        onChange={setTab}
        label="ประเภทหน้าจอ"
        idPrefix="theme"
      />
      <fieldset
        id={`theme-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`theme-tab-${tab}`}
        disabled={disabled}
        className="flex flex-col gap-5"
      >
        <Section design={design} setDesignField={setDesignField} />
      </fieldset>
    </div>
  );
}
