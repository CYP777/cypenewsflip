import { useState } from "react";
import TabsToggle from "../TabsToggle";
import { BannerSection, SaleSection } from "./MonetizeSections";

const TABS = [
  { id: "banner", label: "แบนเนอร์โฆษณา", Section: BannerSection },
  { id: "sale", label: "การขายออนไลน์", Section: SaleSection },
];

// banners = ค่าจาก useBanners() ของหน้าแม่
export default function MonetizePanel({ banners, disabled }) {
  const [tab, setTab] = useState(TABS[0].id);
  const { Section } = TABS.find((t) => t.id === tab);

  return (
    <div className="flex flex-col gap-5">
      <TabsToggle
        tabs={TABS}
        value={tab}
        onChange={setTab}
        label="การสร้างรายได้"
        idPrefix="monetize"
      />
      <div
        id={`monetize-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`monetize-tab-${tab}`}
        className="flex flex-col gap-8"
      >
        <Section {...banners} disabled={disabled} />
      </div>
    </div>
  );
}
