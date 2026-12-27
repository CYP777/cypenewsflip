import { BrowserRouter, Route, Routes } from "react-router";
import AppLayout from "./components/layouts/AppLayout.jsx";
import AdminLayout from "./components/layouts/AdminLayout.jsx";
import Archive from "./pages/user/Archive.jsx";
import Latest from "./pages/user/Latest.jsx";
import Reader from "./pages/user/Reader.jsx";
import Embed from "./pages/user/Embed.jsx";
import NotFound from "./pages/NotFound.jsx";
import CreateFlip from "./pages/admin/flipbook/CreateFlip.jsx";
import EditFlip from "./pages/admin/flipbook/EditFlip.jsx";
import Home from "./pages/admin/dashboard/Home.jsx";
import Folder from "./pages/admin/dashboard/Folder.jsx";
import UserProfile from "./pages/admin/profile/Profile.jsx";
import Categories from "./pages/admin/categories/Categories.jsx";
import MemberManagement from "./pages/admin/memberManagement/MemberManagement.jsx";
import { Toaster } from "./components/ui/toast.jsx";
import "./App.css";

// เว็บเดิมลิงก์เข้ามาได้ที่ / (ฉบับล่าสุด) หรือ /issues/YYYY-MM-DD (หนังสือพิมพ์รายวัน)
// เอกสารอื่นอยู่ที่ /issues/<code> เช่น /issues/magazine-0001
export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* หน้า Admin มีเมนูของตัวเอง ไม่ใช้ Navbar ของผู้อ่าน */}
        <Route path="admin" element={<AdminLayout />}>
          <Route index element={<Home />} />
          <Route path="folder" element={<Folder />} />
        </Route>
        <Route path="admin/profile" element={<UserProfile />} />
        <Route path="admin/membermanagement" element={<MemberManagement />} />
        <Route path="admin/categories" element={<Categories />} />
        <Route path="admin/create" element={<CreateFlip />} />
        <Route path="admin/edit/:name" element={<EditFlip />} />
        {/* หน้าสำหรับฝังผ่าน iframe ในเว็บอื่น: มีแต่ Flipbook ไม่มี Navbar */}
        <Route path="embed/:id" element={<Embed />} />
        <Route element={<AppLayout />}>
          <Route index element={<Latest />} />
          <Route path="issues/:id" element={<Reader />} />
          <Route path="archive" element={<Archive />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
      <Toaster />
    </BrowserRouter>
  );
}
