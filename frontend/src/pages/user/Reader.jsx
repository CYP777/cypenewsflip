import { useEffect } from "react";
import { useParams } from "react-router";
import Flipbook from "@/components/Flipbook";
import { ErrorMessage, Loading } from "@/components/Status";
import { getIssuePages } from "@/api";
import { useFetch } from "@/hooks/use-fetch";
import { formatIssueDate, ISO_DATE } from "@/lib/date";
import NotFound from "@/pages/NotFound";

function Reader() {
  const { date } = useParams();
  const valid = ISO_DATE.test(date);
  const { data: issue, error } = useFetch(valid ? date : null, () => getIssuePages(date));

  useEffect(() => {
    if (valid) document.title = `ฉบับ${formatIssueDate(date)}`;
  }, [date, valid]);

  if (!valid) return <NotFound />;
  if (error) return <ErrorMessage error={error} notFound={`ไม่มีฉบับ${formatIssueDate(date)}`} />;
  if (!issue) return <Loading />;

  return (
    <main className="flex min-h-0 flex-1 flex-col sm:px-2 sm:pb-1">
      <h1 className="px-2 py-1 text-sm font-semibold sm:text-base">ฉบับ{formatIssueDate(issue.issueDate)}</h1>
      <div className="min-h-0 flex-1">
        <Flipbook key={issue.issueDate} issueDate={issue.issueDate} pages={issue.pages} viewer={issue.viewer} />
      </div>
    </main>
  );
}

export default Reader;
