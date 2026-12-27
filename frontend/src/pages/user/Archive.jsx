import { useEffect } from "react";
import { Link, useSearchParams } from "react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ErrorMessage, Loading } from "@/components/Status";
import { listCategories, listIssues } from "@/api";
import { useFetch } from "@/hooks/use-fetch";
import { addMonths, currentMonth, formatMonth, formatShortDate, ISO_MONTH } from "@/lib/date";

const ALL = { label: "ทุกหมวดหมู่", value: null };

export default function Archive() {
  const [params, setParams] = useSearchParams();
  const thisMonth = currentMonth();
  const month = ISO_MONTH.test(params.get("month") ?? "") ? params.get("month") : thisMonth;
  const category = params.get("category") || null;
  const setFilter = (next) => {
    const p = { month, ...(category ? { category } : {}), ...next };
    if (!p.category) delete p.category;
    setParams(p);
  };
  const setMonth = (m) => setFilter({ month: m });
  const { data: issues, error, retry } = useFetch(`${month}:${category ?? ""}`, () => listIssues(month, category));
  const { data: categories } = useFetch("categories", listCategories);
  const categoryItems = [ALL, ...(categories ?? []).map((c) => ({ label: c, value: c }))];

  useEffect(() => {
    document.title = `คลังย้อนหลัง ${formatMonth(month)}`;
  }, [month]);

  return (
    <main className="mx-auto w-full max-w-6xl p-4">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-lg font-semibold">คลังย้อนหลัง {formatMonth(month)}</h1>
        <Select items={categoryItems} value={category} onValueChange={(v) => setFilter({ category: v })}>
          <SelectTrigger aria-label="หมวดหมู่" className="h-8 w-auto min-w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false}>
            <SelectGroup>
              {categoryItems.map((c) => (
                <SelectItem key={c.value ?? ""} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <Button variant="outline" size="icon" aria-label="เดือนก่อนหน้า" onClick={() => setMonth(addMonths(month, -1))}>
          <ChevronLeft />
        </Button>
        <label htmlFor="archive-month" className="sr-only">เลือกเดือน</label>
        <Input
          id="archive-month"
          type="month"
          max={thisMonth}
          value={month}
          onChange={(e) => ISO_MONTH.test(e.target.value) && setMonth(e.target.value)}
          className="h-8 w-auto"
        />
        <Button
          variant="outline"
          size="icon"
          aria-label="เดือนถัดไป"
          disabled={month >= thisMonth}
          onClick={() => setMonth(addMonths(month, 1))}
        >
          <ChevronRight />
        </Button>
      </div>

      {error ? (
        <ErrorMessage error={error} onRetry={retry} />
      ) : !issues ? (
        <Loading />
      ) : issues.length === 0 ? (
        <p className="p-6 text-center text-muted-foreground">ไม่มีเอกสารในเดือนนี้</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-4">
          {issues.map((it) => (
            <li key={it.id}>
              <Link
                to={`/issues/${it.slug}`}
                className="group block rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <img
                  src={it.coverThumbUrl}
                  alt=""
                  draggable={false}
                  referrerPolicy="no-referrer"
                  className="aspect-3/4 w-full rounded-md border bg-white object-cover object-top shadow-sm transition group-hover:shadow-md"
                />
                <span className="mt-1 block text-center text-sm">
                  {it.issueTitle ?? formatShortDate(it.issueDate)}
                </span>
                {it.issueTitle && (
                  <span className="block text-center text-xs text-muted-foreground">{formatShortDate(it.issueDate)}</span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
