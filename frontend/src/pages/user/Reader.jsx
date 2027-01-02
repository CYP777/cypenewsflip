import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import Flipbook from "@/components/Flipbook";
import { CenteredLoading, ErrorMessage, Loading } from "@/components/Status";
import { getIssuePages } from "@/api";
import { useFetch } from "@/hooks/use-fetch";
import { embedShareUrl, notifyLoaded, needsParentToken, transparentEmbed } from "@/lib/embed";
import { issueLabel } from "@/lib/issue";
import PasswordForm from "./PasswordForm";

// :id เป็นวันที่ (หนังสือพิมพ์รายวัน) หรือ code ของเอกสารอื่น เช่น magazine-0001
// ลิงก์เก่าที่ใช้ id ของเอกสาร จะถูกเปลี่ยน URL เป็นแบบหลัก
// embed: ใช้ใน /embed/:id ไม่มีหัวเรื่อง เต็มความสูงของ iframe
function Reader({ embed = false }) {
  const { id } = useParams();
  const [unlocks, setUnlocks] = useState(0); // เพิ่มเมื่อใส่รหัสผ่านถูก เพื่อโหลดใหม่
  const { data: issue, error, retry } = useFetch(`${id}#${unlocks}`, () => getIssuePages(id));
  const title = issue ? issueLabel(issue) : null;
  const navigate = useNavigate();
  const slug = issue?.slug;

  useEffect(() => {
    if (slug && slug !== id) navigate(`/${embed ? "embed" : "issues"}/${slug}`, { replace: true });
  }, [slug, id, embed, navigate]);

  useEffect(() => {
    if (title) document.title = title;
  }, [title]);

  useEffect(() => {
    if (embed && error) notifyLoaded();
  }, [embed, error]);

  if (error?.message === "password_required") return <PasswordForm key={id} id={id} onUnlocked={() => setUnlocks((n) => n + 1)} />;
  if (error) return <ErrorMessage error={error} notFound="ไม่พบเอกสารนี้" onRetry={retry} />;
  if (!issue) return embed ? <CenteredLoading /> : <Loading />;

  // ฝังในเว็บอื่น: ผู้อ่านเปิดได้เฉพาะในเว็บนั้น จึงแชร์ลิงก์ของเว็บนั้น (ไม่ได้ส่งมา = ปิดปุ่มแชร์)
  const shareUrl = needsParentToken ? embedShareUrl() : `${location.origin}/issues/${issue.slug}`;

  return (
    <main className={embed ? "flex h-dvh flex-col" : "flex min-h-0 flex-1 flex-col sm:px-2 sm:pb-1"}>
      {embed ? <h1 className="sr-only">{title}</h1> : <h1 className="px-2 py-1 text-sm font-semibold sm:text-base">{title}</h1>}
      <div className="min-h-0 flex-1">
        <Flipbook key={issue.id} issueId={issue.id} issueDate={issue.issueDate} pages={issue.pages} viewer={issue.viewer} watermarkMode={issue.watermark} toolbarPosition={issue.toolbarPosition} design={issue.design} shareUrl={shareUrl} transparent={embed && transparentEmbed} onLoaded={embed ? notifyLoaded : undefined} />
      </div>
    </main>
  );
}

export default Reader;
