import { BrowserRouter, Route, Routes } from "react-router";
import AppLayout from "./components/layouts/AppLayout.jsx";
import Archive from "./pages/user/Archive.jsx";
import Latest from "./pages/user/Latest.jsx";
import Reader from "./pages/user/Reader.jsx";
import NotFound from "./pages/NotFound.jsx";
import CreateFlip from "./pages/admin/CreateFlip.jsx";
import Dashboard from "./pages/admin/Dashboard.jsx";
import "./App.css";

// เว็บเดิมลิงก์เข้ามาได้ที่ / (ฉบับล่าสุด) หรือ /issues/YYYY-MM-DD (ฉบับตามวันที่)
export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* หน้า Admin มีเมนูของตัวเอง ไม่ใช้ Navbar ของผู้อ่าน */}
        <Route path="admin" element={<Dashboard />} />
        <Route path="admin/create" element={<CreateFlip />} />
        <Route element={<AppLayout />}>
          <Route index element={<Latest />} />
          <Route path="issues/:date" element={<Reader />} />
          <Route path="archive" element={<Archive />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
