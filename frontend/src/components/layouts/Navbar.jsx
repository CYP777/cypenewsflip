import { useRef, useState } from "react";
import { NavLink, useNavigate } from "react-router";
import { CalendarDays, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { logout } from "@/api";
import { cn } from "@/lib/utils";

const linkClass = ({ isActive }) =>
  cn("rounded-md px-2 py-1 text-sm whitespace-nowrap hover:bg-muted", isActive && "bg-muted font-medium");

// จอเล็กเหลือแถวเดียว (ปุ่มปฏิทิน + ปุ่มออกจากระบบแบบไอคอน) ให้หนังสือพิมพ์ได้พื้นที่มากที่สุด
export default function Navbar() {
  const navigate = useNavigate();
  const [date, setDate] = useState("");
  const pickerRef = useRef(null);

  return (
    <header className="flex items-center gap-2 border-b px-2 py-1.5 sm:px-4 sm:py-2">
      <nav aria-label="เมนูหลัก" className="flex items-center gap-1">
        <NavLink to="/" end className={linkClass}>
          ฉบับล่าสุด
        </NavLink>
        <NavLink to="/archive" className={linkClass}>
          คลังย้อนหลัง
        </NavLink>
      </nav>

      <form
        className="ml-auto hidden items-center gap-1 sm:flex"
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

      {/* จอเล็ก: กดแล้วเปิดตัวเลือกวันที่ของเครื่อง เลือกแล้วไปที่ฉบับนั้นทันที */}
      <div className="relative ml-auto sm:hidden">
        <Button
          size="icon"
          variant="ghost"
          aria-label="เลือกวันที่"
          onClick={() => {
            try {
              pickerRef.current?.showPicker();
            } catch {
              pickerRef.current?.focus();
            }
          }}
        >
          <CalendarDays />
        </Button>
        <input
          ref={pickerRef}
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-0"
          onChange={(e) => e.target.value && navigate(`/issues/${e.target.value}`)}
        />
      </div>

      <Button size="sm" variant="ghost" onClick={logout} aria-label="ออกจากระบบ" className="max-sm:size-8 max-sm:px-0">
        <LogOut />
        <span className="max-sm:hidden">ออกจากระบบ</span>
      </Button>
    </header>
  );
}
