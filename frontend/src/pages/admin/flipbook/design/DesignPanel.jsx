import { useState } from "react";
import DesignSections from "./DesignSections";
import TabsToggle from "../TabsToggle";
import { TABS } from "./sections";

export default function DesignPanel({ design, setDesignField, disabled }) {
  const [tab, setTab] = useState(TABS[0].id);

  return (
    <div className="flex flex-col gap-5">
      <TabsToggle
        tabs={TABS}
        value={tab}
        onChange={setTab}
        label="หมวดการออกแบบ"
        idPrefix="design"
      />
      <form
        id={`design-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`design-tab-${tab}`}
        className="flex flex-col gap-5"
        onSubmit={(e) => e.preventDefault()}
      >
        <fieldset disabled={disabled} className="contents">
          <DesignSections
            sections={TABS.find((t) => t.id === tab).sections}
            design={design}
            setDesignField={setDesignField}
            disabled={disabled}
          />
        </fieldset>
      </form>
    </div>
  );
}
