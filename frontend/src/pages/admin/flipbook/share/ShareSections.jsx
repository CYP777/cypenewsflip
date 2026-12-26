import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Textarea } from "@/components/ui/textarea";
import { Facebook, X } from "@thesvg/react";
import { cn } from "@/lib/utils";

const PENDING = "ลิงก์จะพร้อมใช้หลังเผยแพร่";

// shareUrl: ลิงก์หน้าแชร์ของแต่ละช่องทาง
const PLATFORMS = [
  {
    id: "facebook",
    label: "Facebook",
    icon: Facebook,
    shareUrl: (link) =>
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}`,
  },
  {
    id: "x",
    label: "X",
    icon: X,
    shareUrl: (link) =>
      `https://x.com/intent/post?url=${encodeURIComponent(link)}`,
  },
];

function useCopy() {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return [copied, copy];
}

export function CopyButton({ text, label }) {
  const [copied, copy] = useCopy();
  return (
    <InputGroupButton
      size="icon-xs"
      aria-label={copied ? "คัดลอกแล้ว" : label}
      onClick={() => copy(text)}
      disabled={!text}
      className={cn("text-brand/50 hover:text-brand", copied && "text-brand")}
    >
      {copied ? <Check /> : <Copy />}
    </InputGroupButton>
  );
}

export function SocialSection({ link }) {
  const share = (shareUrl) =>
    window.open(shareUrl(link), "_blank", "noopener,noreferrer");

  return (
    <>
      <div className="grid grid-cols-2 gap-6 px-2">
        {PLATFORMS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => share(p.shareUrl)}
            disabled={!link}
            title={link ? undefined : PENDING}
            className="group flex flex-col overflow-hidden rounded-sm border border-transparent text-sm outline-none transition hover:border-brand/20 hover:shadow-md focus-visible:border-brand/40 focus-visible:ring-2 focus-visible:ring-brand/30 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-transparent disabled:hover:shadow-none"
          >
            <span className="flex aspect-square w-full items-center justify-center bg-muted/60">
              <p.icon className="size-1/2" aria-hidden="true" />
            </span>
            <span className="py-2">{p.label}</span>
          </button>
        ))}
      </div>

      <Field>
        <FieldLabel htmlFor="share-link" className="text-base font-normal">
          คัดลอกลิงก์
        </FieldLabel>
        <InputGroup className="border-brand/25">
          <InputGroupInput
            id="share-link"
            readOnly
            value={link ?? ""}
            placeholder={PENDING}
            onFocus={(e) => e.target.select()}
            className="text-muted-foreground"
          />
          <InputGroupAddon align="inline-end">
            <CopyButton text={link} label="คัดลอกลิงก์" />
          </InputGroupAddon>
        </InputGroup>
      </Field>
    </>
  );
}

export function EmbedSection({ embedUrl }) {
  const code = embedUrl
    ? `<iframe src="${embedUrl}" width="100%" height="600" style="border:0" allowfullscreen></iframe>`
    : "";

  return (
    <Field>
      <div className="flex items-center justify-between">
        <FieldLabel htmlFor="share-embed" className="text-base font-normal">
          โค้ดสำหรับฝัง
        </FieldLabel>
        <CopyButton text={code} label="คัดลอกโค้ด" />
      </div>
      <Textarea
        id="share-embed"
        disabled
        readOnly
        rows={4}
        value={code}
        placeholder={PENDING}
        onFocus={(e) => e.target.select()}
        className="resize-none border-brand/25 font-mono text-xs text-muted-foreground"
      />
    </Field>
  );
}
