import { useState } from "react";
import { NavLink, useNavigate } from "react-router";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { logout } from "@/api";
import { cn } from "@/lib/utils";

const linkClass = ({ isActive }) =>
  cn("rounded-md px-2 py-1 text-sm hover:bg-muted", isActive && "bg-muted font-medium");

export default function Navbar() {
  const navigate = useNavigate();
  const [date, setDate] = useState("");

  return (
    <header className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
      <nav aria-label="เมนูหลัก" className="flex items-center gap-1">
        <NavLink to="/" end className={linkClass}>
          ฉบับล่าสุด
        </NavLink>
        <NavLink to="/archive" className={linkClass}>
          คลังย้อนหลัง
        </NavLink>
      </nav>
      <form
        className="ml-auto flex items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (date) navigate(`/issues/${date}`);
        }}
      >
        <label htmlFor="issue-date" className="text-sm text-muted-foreground">
          เลือกวันที่
        </label>
        <Input id="issue-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-8 w-auto" />
        <Button type="submit" size="sm" variant="outline" disabled={!date}>
          เปิดอ่าน
        </Button>
      </form>
      <Button size="sm" variant="ghost" onClick={logout}>
        <LogOut />
        ออกจากระบบ
      </Button>
    </header>
  );
}
