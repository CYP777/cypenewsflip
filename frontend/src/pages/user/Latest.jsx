import { Navigate } from "react-router";
import { ErrorMessage, Loading } from "@/components/Status";
import { getLatestIssue } from "@/api";
import { useFetch } from "@/hooks/use-fetch";

// "/" เปิดฉบับล่าสุด: เปลี่ยน URL เป็น /issues/<วันที่> ให้แชร์/บุ๊กมาร์กได้
export default function Latest() {
  const { data, error } = useFetch("latest", getLatestIssue);
  if (error) return <ErrorMessage error={error} notFound="ยังไม่มีฉบับที่เผยแพร่" />;
  if (!data) return <Loading />;
  return <Navigate to={`/issues/${data.issueDate}`} replace />;
}
