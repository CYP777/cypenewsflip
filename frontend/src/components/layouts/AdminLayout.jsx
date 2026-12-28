import { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router";
import { BrandMark } from "@/components/admin/BrandMark";
import { TabBar } from "@/components/admin/TabBar";
import { ChevronDown, LogOut, Tags, UserPen, Users } from "lucide-react";
import { getMe, logout } from "@/api";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const TABS = [
  { id: "home", label: "หน้าแรก", path: "/admin" },
  { id: "folder", label: "โฟลเดอร์งาน", path: "/admin/folder" },
  { id: "jobs", label: "สถานะ Flow", path: "/admin/jobs" },
];

const ADMIN_SETTINGS = [
  { id: "profile", label: "แก้ไขโปรไฟล์", path: "/admin/profile", icon: UserPen },
  { id: "memberManagement", label: "จัดการสมาชิก", path: "/admin/membermanagement", icon: Users },
  { id: "categories", label: "จัดการหมวดหมู่", path: "/admin/categories", icon: Tags },
];

export default function AdminLayout() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const active = TABS.find((t) => t.path === pathname.replace(/\/$/, "")) ?? TABS[0];
  const [me, setMe] = useState(null);

  useEffect(() => {
    getMe().then(setMe).catch(() => setMe(null));
  }, []);

  const username = me ? `คุณ ${me.firstName ?? ""} ${me.lastName ?? ""}`.trim() : "";

  return (
    <div className="min-h-dvh mx-auto flex max-w-7xl flex-col gap-6 p-4">
      <header className="flex items-center gap-3 bg-transparent px-4 py-3">
        <span className="text-3xl font-semibold text-brand flex items-center gap-3"><BrandMark />CypFlip</span>
        <div className="ml-auto flex items-center gap-2">
          <TabBar
            tabs={TABS}
            activeId={active.id}
            onChange={(id) => navigate(TABS.find((t) => t.id === id).path)}
          />
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger className="ml-auto flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-base font-medium text-brand outline-none hover:text-brand/70 focus-visible:ring-2 focus-visible:ring-brand/50 data-popup-open:[&>svg]:rotate-180 data-popup-open:text-brand/70">
            สวัสดี, {username}
            <ChevronDown className="size-4 transition-transform" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-48">
            {ADMIN_SETTINGS.map(({ id, label, path, icon: Icon }) => (
              <DropdownMenuItem key={id} onClick={() => navigate(path)}>
                <Icon />
                {label}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={logout}>
              <LogOut />
              ออกจากระบบ
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <main className="relative isolate min-h-screen overflow-hidden">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
          <div className="absolute -bottom-40 left-1/2 h-175 w-275 -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse,rgba(52,211,153,0.28)_0%,rgba(52,211,153,0.15)_40%,transparent_75%)] blur-[90px]" />
        </div>
        <div className="mx-auto flex w-full flex-col gap-6 p-4">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
