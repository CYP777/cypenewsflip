import { useEffect } from "react";
import { useParams } from "react-router";
import Flipbook from "@/components/Flipbook";
import { ErrorMessage, Loading } from "@/components/Status";
import { getIssuePages } from "@/api";
import { useFetch } from "@/hooks/use-fetch";
import { issueLabel } from "@/lib/issue";

// :id เป็น id ของเอกสาร หรือวันที่ (ลิงก์เดิมของหนังสือพิมพ์รายวัน)
// embed: ใช้ใน /embed/:id ไม่มีหัวเรื่อง เต็มความสูงของ iframe
function Reader({ embed = false }) {
  const { id } = useParams();
  const { data: issue, error } = useFetch(id, () => getIssuePages(id));
  const title = issue ? issueLabel(issue) : null;

  useEffect(() => {
    if (title) document.title = title;
  }, [title]);

  if (error) return <ErrorMessage error={error} notFound="ไม่พบเอกสารนี้" />;
  if (!issue) return <Loading />;

  return (
    <main className={embed ? "flex h-dvh flex-col" : "flex min-h-0 flex-1 flex-col sm:px-2 sm:pb-1"}>
      {embed ? <h1 className="sr-only">{title}</h1> : <h1 className="px-2 py-1 text-sm font-semibold sm:text-base">{title}</h1>}
      <div className="min-h-0 flex-1">
        <Flipbook key={issue.id} issueId={issue.id} issueDate={issue.issueDate} pages={issue.pages} viewer={issue.viewer} />
      </div>
    </main>
  );
}

export default Reader;
