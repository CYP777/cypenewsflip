import { useEffect } from "react";
import { Link, useSearchParams } from "react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorMessage, Loading } from "@/components/Status";
import { listIssues } from "@/api";
import { useFetch } from "@/hooks/use-fetch";
import { addMonths, currentMonth, formatMonth, formatShortDate, ISO_MONTH } from "@/lib/date";

export default function Archive() {
  const [params, setParams] = useSearchParams();
  const thisMonth = currentMonth();
  const month = ISO_MONTH.test(params.get("month") ?? "") ? params.get("month") : thisMonth;
  const setMonth = (m) => setParams({ month: m });
  const { data: issues, error } = useFetch(month, () => listIssues(month));

  useEffect(() => {
    document.title = `คลังย้อนหลัง ${formatMonth(month)}`;
  }, [month]);

  return (
    <main className="mx-auto w-full max-w-6xl p-4">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-lg font-semibold">คลังย้อนหลัง {formatMonth(month)}</h1>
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
        <ErrorMessage error={error} />
      ) : !issues ? (
        <Loading />
      ) : issues.length === 0 ? (
        <p className="p-6 text-center text-muted-foreground">ไม่มีฉบับในเดือนนี้</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-4">
          {issues.map((it) => (
            <li key={it.issueDate}>
              <Link
                to={`/issues/${it.issueDate}`}
                className="group block rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <img
                  src={it.coverThumbUrl}
                  alt=""
                  draggable={false}
                  referrerPolicy="no-referrer"
                  className="aspect-[3/4] w-full rounded-md border bg-white object-cover object-top shadow-sm transition group-hover:shadow-md"
                />
                <span className="mt-1 block text-center text-sm">{formatShortDate(it.issueDate)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
