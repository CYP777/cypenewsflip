import { Link } from "react-router";

export default function NotFound() {
  return (
    <main className="flex flex-col items-center gap-2 p-6 text-center">
      <h1 className="text-lg font-semibold">ไม่พบหน้านี้</h1>
      <Link to="/" className="text-sm underline underline-offset-4">ไปฉบับล่าสุด</Link>
    </main>
  );
}
