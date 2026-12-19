import { Outlet, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { redirectToLogin } from "@/api";
import Navbar from "./Navbar";

const LOGIN_ERRORS = {
  expired: "การเข้าสู่ระบบหมดเวลา",
  rejected: "เข้าสู่ระบบไม่สำเร็จ",
  missing_claims: "บัญชีขององค์กรไม่มีอีเมล กรุณาติดต่อผู้ดูแล",
  account_inactive: "บัญชีนี้ถูกระงับการใช้งาน",
};

export default function AppLayout() {
  const [params] = useSearchParams();
  const loginError = params.get("login_error");

  return (
    <div className="flex h-dvh flex-col">
      <Navbar />
      {loginError ? (
        // login ล้มเหลว: ไม่ redirect อัตโนมัติ กันวนลูป
        <div role="alert" className="flex flex-col items-center gap-3 p-6 text-center">
          <p className="text-destructive">{LOGIN_ERRORS[loginError] ?? LOGIN_ERRORS.rejected}</p>
          <Button onClick={redirectToLogin}>เข้าสู่ระบบอีกครั้ง</Button>
        </div>
      ) : (
        <Outlet />
      )}
    </div>
  );
}
