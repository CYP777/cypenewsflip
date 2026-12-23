import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { ErrorMessage, Loading } from "@/components/Status";
import { createOrder, getMe, listPackages, mockPay } from "@/api";
import { useFetch } from "@/hooks/use-fetch";
import { cn } from "@/lib/utils";

const METHOD_LABELS = {
  card: "บัตรเครดิต/เดบิต",
  promptpay: "พร้อมเพย์",
  mobile_banking: "โมบายแบงก์กิ้ง",
  truemoney: "TrueMoney Wallet",
};

// รับเฉพาะ path ภายในเว็บเรา กัน open redirect (ตรงกับ backend)
const safeReturnTo = (v) => (v && /^\/(?![/\\])/.test(v) ? v : "/");
const formatDate = (iso) =>
  new Date(iso).toLocaleDateString("th-TH", { day: "numeric", month: "long", year: "numeric" });
const formatPrice = (price) => Number(price).toLocaleString("th-TH", { maximumFractionDigits: 2 });

// /packages?returnTo=/issues/... : เลือกแพ็กเกจและชำระเงิน แล้วกลับไปหน้าที่ตั้งใจอ่าน
export default function Packages() {
  const [params] = useSearchParams();
  const returnTo = safeReturnTo(params.get("returnTo"));
  const { data, error } = useFetch("packages", listPackages);
  const { data: me } = useFetch("me", getMe);
  const [method, setMethod] = useState("promptpay");
  const [paying, setPaying] = useState(null); // id ของแพ็กเกจที่กำลังจ่าย
  const [payError, setPayError] = useState("");

  useEffect(() => {
    document.title = "สมัครสมาชิก";
  }, []);

  if (error) return <ErrorMessage error={error} />;
  if (!data) return <Loading />;

  const buy = async (pkg) => {
    setPaying(pkg.id);
    setPayError("");
    try {
      const order = await createOrder(pkg.id, method);
      await mockPay(order.id, "paid");
      location.assign(returnTo);
    } catch {
      setPayError("ชำระเงินไม่สำเร็จ กรุณาลองใหม่");
      setPaying(null);
    }
  };

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-4">
      <div>
        <h1 className="text-lg font-semibold">สมัครสมาชิก</h1>
        <p className="text-sm text-muted-foreground">
          {me?.subscription
            ? `คุณเป็นสมาชิกถึง ${formatDate(me.subscription.endAt)} สมัครเพิ่มเพื่อต่ออายุได้`
            : "เอกสารทั้งหมดอ่านได้เฉพาะสมาชิก"}
        </p>
      </div>

      {!data.mock && (
        <p role="alert" className="text-sm text-destructive">ยังไม่เปิดรับชำระเงิน</p>
      )}

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">ช่องทางชำระเงิน</legend>
        <div className="grid grid-cols-2 gap-2">
          {data.methods.map((m) => (
            <label
              key={m}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm has-focus-visible:ring-2 has-focus-visible:ring-brand/30",
                method === m && "border-brand text-brand",
              )}
            >
              <input
                type="radio"
                name="method"
                value={m}
                checked={method === m}
                onChange={() => setMethod(m)}
                className="accent-brand"
              />
              {METHOD_LABELS[m] ?? m}
            </label>
          ))}
        </div>
      </fieldset>

      {data.packages.length === 0 ? (
        <p className="text-sm text-muted-foreground">ยังไม่มีแพ็กเกจ</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {data.packages.map((pkg) => (
            <li key={pkg.id} className="flex items-center gap-4 rounded-lg border p-4">
              <div className="mr-auto">
                <p className="font-medium">{pkg.name}</p>
                <p className="text-sm text-muted-foreground">
                  {formatPrice(pkg.price)} บาท · {pkg.durationDays} วัน
                </p>
              </div>
              <Button
                onClick={() => buy(pkg)}
                disabled={!data.mock || paying != null}
                className="bg-brand text-white hover:bg-brand/90"
              >
                {paying === pkg.id ? "กำลังชำระเงิน…" : "ชำระเงิน (จำลอง)"}
              </Button>
            </li>
          ))}
        </ul>
      )}

      {payError && (
        <p role="alert" className="text-sm text-destructive">{payError}</p>
      )}
    </main>
  );
}
