import { Link } from "react-router";
import { HouseIcon } from "lucide-react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";

// โครงของหน้าตั้งค่าที่เปิดจากเมนูผู้ใช้: พื้นหลัง breadcrumb และหัวเรื่อง
export default function SettingsLayout({ title, description, children }) {
  return (
    <div className="isolate mx-auto flex min-h-dvh max-w-7xl flex-col gap-6 p-4">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <div className="absolute -top-32 left-0 h-80 w-160 rounded-full bg-[radial-gradient(ellipse,rgba(52,211,153,0.4)_0%,rgba(52,211,153,0.2)_40%,transparent_75%)] blur-[60px]" />
        <div className="absolute -bottom-40 left-1/2 h-175 w-275 -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse,rgba(52,211,153,0.28)_0%,rgba(52,211,153,0.15)_40%,transparent_75%)] blur-[90px]" />
      </div>

      <Breadcrumb className="glass w-fit rounded-full px-4 py-2">
        <BreadcrumbList className="gap-1.5 sm:gap-1.5">
          <BreadcrumbItem>
            <BreadcrumbLink render={<Link to="/admin" />} className="flex items-center gap-1.5">
              <HouseIcon className="size-4" aria-hidden="true" />
              หน้าแรก
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage className="font-semibold">{title}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <main className="flex flex-col gap-6 p-4">
        <header>
          <h1 className="text-2xl font-medium text-brand">{title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </header>
        {children}
      </main>
    </div>
  );
}
