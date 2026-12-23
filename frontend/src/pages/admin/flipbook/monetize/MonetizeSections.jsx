import { useEffect, useRef, useState } from "react";
import { PlusCircle, X } from "lucide-react";
import { cn } from "@/lib/utils";

const ACCEPT = "image/jpeg,image/png,image/webp,image/gif";

// รายการแบนเนอร์ (ไฟล์ + URL ตัวอย่าง) เก็บไว้ที่หน้าแม่ เพื่อไม่หายเมื่อสลับเมนู
// TODO: อัปโหลดขึ้น backend เมื่อมี API แบนเนอร์
export function useBanners() {
  const [banners, setBanners] = useState([]);
  const urls = useRef(new Set());

  useEffect(() => {
    const set = urls.current;
    return () => set.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const add = (files) => {
    const next = [...files]
      .filter((f) => f.type.startsWith("image/"))
      .map((file) => {
        const url = URL.createObjectURL(file);
        urls.current.add(url);
        return { id: crypto.randomUUID(), file, url };
      });
    setBanners((b) => [...b, ...next]);
  };

  const remove = (id) =>
    setBanners((b) => {
      const target = b.find((x) => x.id === id);
      if (target) {
        URL.revokeObjectURL(target.url);
        urls.current.delete(target.url);
      }
      return b.filter((x) => x.id !== id);
    });

  return { banners, add, remove };
}

export function BannerSection({ banners, add, remove, disabled }) {
  return (
    <div className="flex flex-col gap-4">
      <label
        className={cn(
          "flex w-fit cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:text-brand",
          disabled && "pointer-events-none opacity-60",
        )}
      >
        <PlusCircle className="size-4 text-brand" aria-hidden="true" />
        <span>เพิ่มรูปภาพ</span>
        <input
          type="file"
          accept={ACCEPT}
          multiple
          disabled={disabled}
          className="sr-only"
          onChange={(e) => {
            add(e.target.files);
            e.target.value = "";
          }}
        />
      </label>

      {banners.length > 0 && (
        <ul className="flex flex-col gap-3">
          {banners.map((b) => (
            <li
              key={b.id}
              className="relative overflow-hidden rounded-md border border-brand/20"
            >
              <img
                src={b.url}
                alt={b.file.name}
                className="block w-full object-contain"
              />
              <button
                type="button"
                onClick={() => remove(b.id)}
                disabled={disabled}
                aria-label={`ลบแบนเนอร์ ${b.file.name}`}
                className="absolute top-1.5 right-1.5 rounded-full bg-background/80 p-1 text-muted-foreground shadow-sm hover:text-destructive disabled:opacity-60"
              >
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SaleSection() {
  return (
    <p className="text-sm text-muted-foreground text-center">ส่วนนี้ยังไม่พร้อมใช้งาน</p>
  );
}
