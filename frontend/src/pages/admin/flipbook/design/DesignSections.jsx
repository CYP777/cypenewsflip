import { ChevronDown } from "lucide-react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import DesignControl from "./DesignControl";

export default function DesignSections({
  sections,
  design,
  setDesignField,
  disabled,
}) {
  const renderItems = (items) =>
    items.map((item) =>
      item.sub_menu ? (
        <Collapsible key={item.id} defaultOpen>
          <CollapsibleTrigger className="group/sub flex w-full items-center gap-2 rounded-lg text-sm font-medium outline-none hover:text-brand/80 focus-visible:ring-2 focus-visible:ring-brand/30">
            <span className="flex-1 text-left">{item.label}</span>
            <ChevronDown
              className="size-4 text-muted-foreground transition-transform group-data-panel-open/sub:rotate-180 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <FieldGroup
              role="group"
              aria-label={item.label}
              className="gap-3 pt-3"
            >
              {renderItems(item.sub_menu)}
            </FieldGroup>
          </CollapsibleContent>
        </Collapsible>
      ) : (
        <Field
          key={item.id}
          // ช่องข้อความ: ชื่ออยู่บรรทัดบน ช่องพิมพ์เต็มความกว้างอยู่บรรทัดล่าง
          orientation={item.type === "text" ? "vertical" : "horizontal"}
          className={item.type === "text" ? "gap-1.5" : "justify-between"}
        >
          <FieldLabel htmlFor={`design-${item.id}`} className="font-normal">
            {item.label}
          </FieldLabel>
          <DesignControl
            item={item}
            value={design[item.id]}
            onChange={(v) => setDesignField(item.id, v)}
            disabled={disabled}
          />
        </Field>
      ),
    );

  return (
    <FieldGroup>
      {sections.map(({ id, label, icon: Icon, sub_menu }) => (
        <Collapsible key={id} defaultOpen>
          <CollapsibleTrigger className="group/section flex w-full items-center gap-2 rounded-lg text-sm font-medium outline-none hover:text-brand focus-visible:ring-2 focus-visible:ring-brand/30">
            <Icon className="size-4 text-brand" aria-hidden="true" />
            <span className="flex-1 text-left">{label}</span>
            <ChevronDown
              className="size-4 text-muted-foreground transition-transform group-data-panel-open/section:rotate-180 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <FieldGroup className="gap-3 pt-3 pl-6">
              {renderItems(sub_menu)}
            </FieldGroup>
          </CollapsibleContent>
        </Collapsible>
      ))}
    </FieldGroup>
  );
}
