import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router";
import AppLayout from "./components/layouts/AppLayout.jsx";
import Archive from "./pages/user/Archive.jsx";
import Latest from "./pages/user/Latest.jsx";
import Reader from "./pages/user/Reader.jsx";
import Embed from "./pages/user/Embed.jsx";
import NotFound from "./pages/NotFound.jsx";
import { Toaster } from "./components/ui/toast.jsx";
import { Loading } from "./components/Status.jsx";
import "./App.css";

// หน้า Admin โหลดเมื่อเปิดเท่านั้น ผู้อ่าน (โดยเฉพาะใน iframe) ไม่ต้องโหลดโค้ดและไลบรารีของ Admin
const AdminLayout = lazy(() => import("./components/layouts/AdminLayout.jsx"));
const CreateFlip = lazy(() => import("./pages/admin/flipbook/CreateFlip.jsx"));
const EditFlip = lazy(() => import("./pages/admin/flipbook/EditFlip.jsx"));
const Home = lazy(() => import("./pages/admin/dashboard/Home.jsx"));
const Folder = lazy(() => import("./pages/admin/dashboard/Folder.jsx"));
const Jobs = lazy(() => import("./pages/admin/dashboard/Jobs.jsx"));
const UserProfile = lazy(() => import("./pages/admin/profile/Profile.jsx"));
const Categories = lazy(() => import("./pages/admin/categories/Categories.jsx"));
const MemberManagement = lazy(() => import("./pages/admin/memberManagement/MemberManagement.jsx"));

// เว็บเดิมลิงก์เข้ามาได้ที่ / (ฉบับล่าสุด) หรือ /issues/YYYY-MM-DD (หนังสือพิมพ์รายวัน)
// เอกสารอื่นอยู่ที่ /issues/<code> เช่น /issues/magazine-0001
export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<Loading />}>
        <Routes>
          {/* หน้า Admin มีเมนูของตัวเอง ไม่ใช้ Navbar ของผู้อ่าน */}
          <Route path="admin" element={<AdminLayout />}>
            <Route index element={<Home />} />
            <Route path="folder" element={<Folder />} />
            <Route path="jobs" element={<Jobs />} />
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
      </Suspense>
      <Toaster />
    </BrowserRouter>
  );
}
