import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Pagination, PaginationContent, PaginationEllipsis, PaginationItem } from "@/components/ui/pagination";

// เลขหน้าที่แสดง: หน้าแรก หน้าสุดท้าย และหน้าข้าง ๆ หน้าปัจจุบัน ช่องว่างระหว่างนั้นเป็น "…"
function pageItems(page, totalPages) {
  const pages = [...new Set([1, page - 1, page, page + 1, totalPages])]
    .filter((p) => p >= 1 && p <= totalPages)
    .sort((a, b) => a - b);
  return pages.flatMap((p, i) => (i > 0 && p - pages[i - 1] > 1 ? ["gap-" + p, p] : [p]));
}

// ปุ่มเปลี่ยนหน้าของรายการ (ใช้ <button> จึงกดด้วยคีย์บอร์ดและปิดใช้งานได้)
export function ListPagination({ page, totalPages, onChange, disabled = false, className }) {
  if (totalPages <= 1) return null;
  return (
    <Pagination className={className}>
      <PaginationContent>
        <PaginationItem>
          <Button
            variant="ghost"
            size="icon"
            aria-label="หน้าก่อนหน้า"
            disabled={disabled || page <= 1}
            onClick={() => onChange(page - 1)}
          >
            <ChevronLeftIcon className="size-4" />
          </Button>
        </PaginationItem>
        {pageItems(page, totalPages).map((p) =>
          typeof p === "string" ? (
            <PaginationItem key={p}>
              <PaginationEllipsis />
            </PaginationItem>
          ) : (
            <PaginationItem key={p}>
              <Button
                variant={p === page ? "outline" : "ghost"}
                size="icon"
                aria-label={`หน้า ${p}`}
                aria-current={p === page ? "page" : undefined}
                disabled={disabled}
                onClick={() => p !== page && onChange(p)}
              >
                {p}
              </Button>
            </PaginationItem>
          )
        )}
        <PaginationItem>
          <Button
            variant="ghost"
            size="icon"
            aria-label="หน้าถัดไป"
            disabled={disabled || page >= totalPages}
            onClick={() => onChange(page + 1)}
          >
            <ChevronRightIcon className="size-4" />
          </Button>
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  );
}
