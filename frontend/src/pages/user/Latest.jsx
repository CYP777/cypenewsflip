import { Navigate } from "react-router";
import { ErrorMessage, Loading } from "@/components/Status";
import { getLatestIssue } from "@/api";
import { useFetch } from "@/hooks/use-fetch";

// "/" เปิดเอกสารล่าสุด: เปลี่ยน URL เป็น /issues/<slug> ให้แชร์/บุ๊กมาร์กได้
export default function Latest() {
  const { data, error, retry } = useFetch("latest", getLatestIssue);
  if (error) return <ErrorMessage error={error} notFound="ยังไม่มีฉบับที่เผยแพร่" onRetry={retry} />;
  if (!data) return <Loading />;
  return <Navigate to={`/issues/${data.slug}`} replace />;
}
