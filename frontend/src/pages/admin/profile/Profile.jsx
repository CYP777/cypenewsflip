import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { CameraIcon, HouseIcon, ImageUpIcon, Loader2, MailIcon, Save, SmartphoneIcon, Trash2Icon, UserIcon } from "lucide-react";
import { deleteMyAvatar, getMe, updateMe, updateMyAvatar } from "@/api";
import { ROLE_LABELS, fullNameOf, initialOf } from "@/lib/member";
import bannerUrl from "@/assets/profile-banner.svg";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { LoadFailed } from "@/components/admin/LoadFailed";
import { TabBar } from "@/components/admin/TabBar";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { toast } from "@/components/ui/toast";
import { Card, CardAction, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const TABS = [
  { id: "basic_info", label: "ข้อมูลทั่วไป" },
  { id: "2fa", label: "การยืนยันตัวตน 2 ขั้นตอน" },
]

const TWO_FA_OPTIONS = [
  { id: "email_auth", icon: MailIcon, label: "การยืนยันตัวตน 2 ขั้นตอนด้วย Email", description: "รับรหัสยืนยันแบบใช้ครั้งเดียว (OTP) ผ่านทางอีเมลของคุณทุกครั้งที่คุณเข้าสู่ระบบ", status: "pending" },
  { id: "auth_app", icon: SmartphoneIcon, label: "การยืนยันตัวตน 2 ขั้นตอนด้วย App", description: "ใช้แอป Authenticator เช่น Google Authenticator หรือ Authy เพื่อสร้างรหัสยืนยันตัวตน", status: "pending" },
]

const TWO_FA_STATUS_LABELS = { pending: "เร็ว ๆ นี้" };

const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"];

const AVATAR_SIZE = 512;

// ตัดกลางรูปเป็นสี่เหลี่ยมจัตุรัสแล้วย่อเป็น JPEG ก่อนอัปโหลด (ข้อมูลตำแหน่งในรูปถูกตัดทิ้งไปด้วย)
async function toAvatar(file) {
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = AVATAR_SIZE;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; // JPEG ไม่มีพื้นโปร่งใส
  ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
  ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  image.close();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
  if (!blob) throw new Error("encode_failed");
  return blob;
}

function ProfilePreview({ profile, onAvatarSaved, disabled }) {
  const fullName = fullNameOf(profile);
  const initial = initialOf(profile);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  const removeAvatar = async () => {
    setBusy(true);
    try {
      await deleteMyAvatar();
      onAvatarSaved(null);
      toast.success("ลบรูปโปรไฟล์แล้ว");
    } catch {
      toast.error("ลบรูปไม่สำเร็จ", { description: "กรุณาลองใหม่" });
    } finally {
      setBusy(false);
    }
  };

  const onPick = async (e) => {
    const file = e.target.files[0];
    e.target.value = ""; // ให้เลือกไฟล์เดิมซ้ำได้
    if (!file) return;
    if (!AVATAR_TYPES.includes(file.type)) return toast.error("รองรับเฉพาะไฟล์ JPG, PNG และ WebP");
    setBusy(true);
    try {
      const blob = await toAvatar(file).catch(() => null);
      if (!blob) return toast.error("เปิดไฟล์รูปนี้ไม่ได้", { description: "กรุณาเลือกรูปอื่น" });
      const { avatarUrl } = await updateMyAvatar(blob);
      onAvatarSaved(avatarUrl);
      toast.success("บันทึกรูปโปรไฟล์แล้ว");
    } catch {
      toast.error("บันทึกรูปไม่สำเร็จ", { description: "กรุณาลองใหม่" });
    } finally {
      setBusy(false);
    }
  };

  const openPicker = () => fileRef.current.click();

  const avatarButton = {
    disabled: disabled || busy,
    "aria-busy": busy,
    className:
      "group relative size-24 cursor-pointer rounded-full ring-4 ring-white outline-none focus-visible:ring-brand disabled:cursor-default dark:ring-white/10 dark:focus-visible:ring-brand",
    children: (
      <>
        <span className="flex size-full items-center justify-center overflow-hidden rounded-full bg-emerald-50 text-3xl font-medium text-brand dark:bg-emerald-950">
          {profile.avatarUrl ? (
            <img src={profile.avatarUrl} alt="" className="size-full object-cover" />
          ) : (
            initial ?? <UserIcon className="size-10" aria-hidden="true" />
          )}
        </span>
        <span
          aria-hidden="true"
          className="absolute -right-1 -bottom-1 flex size-8 items-center justify-center rounded-full bg-brand text-white ring-2 ring-white transition-transform group-enabled:group-hover:scale-110 motion-reduce:transition-none dark:text-black dark:ring-black"
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <CameraIcon className="size-4" />}
        </span>
      </>
    ),
  };

  return (
    <aside aria-label="ตัวอย่างโปรไฟล์" className="glass h-fit overflow-hidden rounded-2xl">
      <img src={bannerUrl} alt="" className="h-32 w-full object-cover" />
      <div className="-mt-12 flex flex-col items-center gap-3 px-5 pb-6 text-center">
        <input
          ref={fileRef}
          type="file"
          accept={AVATAR_TYPES.join(",")}
          aria-label="เลือกรูปโปรไฟล์"
          className="hidden"
          onChange={onPick}
        />
        {/* มีรูปแล้ว: กดเปิดเมนูเปลี่ยน/ลบ, ยังไม่มีรูป: กดแล้วเลือกไฟล์เลย */}
        {profile.avatarUrl ? (
          <DropdownMenu>
            <DropdownMenuTrigger aria-label="แก้ไขรูปโปรไฟล์" {...avatarButton} />
            <DropdownMenuContent align="center" className="w-40">
              <DropdownMenuItem onClick={openPicker}>
                <ImageUpIcon />
                เปลี่ยนรูป
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onClick={removeAvatar}>
                <Trash2Icon />
                ลบรูป
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <button type="button" aria-label="เพิ่มรูปโปรไฟล์" onClick={openPicker} {...avatarButton} />
        )}
        <div className="w-full wrap-break-word">
          <p className="text-lg font-semibold">{fullName || "ยังไม่ได้ระบุชื่อ"}</p>
          <p className="text-sm text-muted-foreground">
            {profile.userName ? `@${profile.userName}` : "ยังไม่มีชื่อผู้ใช้"}
          </p>
        </div>
        {profile.role && (
          <span className="rounded-full bg-brand/10 px-3 py-0.5 text-xs font-medium text-brand">
            {ROLE_LABELS[profile.role] ?? profile.role}
          </span>
        )}
        <p className="flex max-w-full items-center gap-1.5 text-sm text-muted-foreground">
          <MailIcon className="size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-all">{profile.email || "-"}</span>
        </p>
      </div>
    </aside>
  );
}

const SAVE_ERRORS = {
  invalid_first_name: "กรุณากรอกชื่อ ไม่เกิน 100 ตัวอักษร",
  invalid_last_name: "นามสกุลต้องไม่เกิน 100 ตัวอักษร",
  invalid_username: "ชื่อผู้ใช้ต้องมี 3-30 ตัวอักษร ใช้ได้เฉพาะ a-z 0-9 . _ และ - เท่านั้น",
  username_taken: "ชื่อผู้ใช้นี้มีคนใช้แล้ว",
};

const toForm = ({ firstName, lastName, userName, email, role, avatarUrl }) => ({
  firstName: firstName ?? "",
  lastName: lastName ?? "",
  userName: userName ?? "",
  email: email ?? "",
  role: role ?? "",
  avatarUrl: avatarUrl ?? null,
});

function BasicInfoSection() {
  const [profile, setProfile] = useState(() => toForm({}));
  const [status, setStatus] = useState("loading"); // loading | ready | saving | error (โหลดไม่สำเร็จ)
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let ignore = false;
    setStatus("loading");
    getMe()
      .then((me) => {
        if (ignore) return;
        setProfile(toForm(me));
        setStatus("ready");
      })
      .catch(() => !ignore && setStatus("error"));
    return () => {
      ignore = true;
    };
  }, [attempt]);

  const onChange = (e) => {
    const { name, value } = e.target;
    setProfile((p) => ({ ...p, [name]: value }));
    setError("");
  };

  // รูปบันทึกทันทีที่เลือก: อัปเดตเฉพาะรูป ไม่ทับข้อความที่พิมพ์ค้างไว้ในฟอร์ม
  const onAvatarSaved = (avatarUrl) => setProfile((p) => ({ ...p, avatarUrl }));

  const saveChange = async (e) => {
    e.preventDefault();
    setStatus("saving");
    setError("");
    try {
      const { firstName, lastName, userName } = profile;
      setProfile(toForm(await updateMe({ firstName, lastName, userName })));
      toast.success("บันทึกโปรไฟล์แล้ว");
    } catch (err) {
      setError(SAVE_ERRORS[err.message] ?? "บันทึกไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      setStatus("ready");
    }
  };

  if (status === "error")
    return <LoadFailed title="โหลดข้อมูลโปรไฟล์ไม่สำเร็จ" onRetry={() => setAttempt((n) => n + 1)} />;

  return (
    <section className="grid gap-6 lg:grid-cols-[20rem_minmax(0,1fr)]">
      <ProfilePreview
        profile={profile}
        onAvatarSaved={onAvatarSaved}
        disabled={status !== "ready"}
      />

      <form onSubmit={saveChange} className="glass h-fit rounded-2xl p-6">
        <div className="mb-5 flex items-center justify-between gap-3">
          <h2 className="text-lg font-medium">ข้อมูลทั่วไป</h2>
          <Button type="submit" disabled={status !== "ready"}>
            {status === "saving" ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
            {status === "saving" ? "กำลังบันทึก" : "บันทึก"}
          </Button>
        </div>
        <FieldSet disabled={status !== "ready"}>
          <FieldGroup>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="firstName">ชื่อ</FieldLabel>
                <Input id="firstName" name="firstName" autoComplete="given-name" required maxLength={100} value={profile.firstName} onChange={onChange} />
              </Field>
              <Field>
                <FieldLabel htmlFor="lastName">นามสกุล</FieldLabel>
                <Input id="lastName" name="lastName" autoComplete="family-name" maxLength={100} value={profile.lastName} onChange={onChange} />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="userName">ชื่อผู้ใช้ (username)</FieldLabel>
              <Input id="userName" name="userName" autoComplete="username" required maxLength={30} value={profile.userName} onChange={onChange} />
              <FieldDescription className="text-xs">ชื่อผู้ใช้ต้องมีจำนวนไม่เกิน 30 ตัวอักษร ใช้ได้เฉพาะ a-z 0-9 . _ -</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="email">อีเมล</FieldLabel>
              <Input id="email" type="email" value={profile.email} disabled />
              <FieldDescription className="text-xs">อีเมลมาจากบัญชีขององค์กร แก้ไขที่นี่ไม่ได้</FieldDescription>
            </Field>
          </FieldGroup>
        </FieldSet>
        {error && <FieldError className="mt-5">{error}</FieldError>}
      </form>
    </section>
  );
}

function TwoFactorSection() {
  return (
    <section className="grid gap-4 md:grid-cols-2">
      {TWO_FA_OPTIONS.map(({ id, icon: Icon, label, description, status }) => (
        <Card key={id} className="glass rounded-2xl bg-white/30 ring-0 dark:bg-white/5 [--card-spacing:--spacing(6)]">
          <CardHeader className="gap-2">
            <span className="mb-2 flex size-10 items-center justify-center rounded-full bg-brand/10 text-brand">
              <Icon className="size-5" aria-hidden="true" />
            </span>
            <CardAction className="row-span-1 rounded-full bg-muted px-3 py-0.5 text-xs font-medium text-muted-foreground">
              {TWO_FA_STATUS_LABELS[status]}
            </CardAction>
            <CardTitle className="col-span-full">
              <h2>{label}</h2>
            </CardTitle>
            <CardDescription className="col-span-full">{description}</CardDescription>
          </CardHeader>
        </Card>
      ))}
    </section>
  );
}

export default function UserProfile() {
  const navigate = useNavigate();
  const [tab, setTab] = useState(TABS[0].id);

  return (
    <div className="isolate min-h-dvh mx-auto flex max-w-7xl flex-col gap-6 p-4">
      {/* แสงสีด้านหลัง ให้แผ่นกระจกมีสีให้เบลอ */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <div className="absolute -top-32 left-0 h-80 w-160 rounded-full bg-[radial-gradient(ellipse,rgba(52,211,153,0.4)_0%,rgba(52,211,153,0.2)_40%,transparent_75%)] blur-[60px]" />
      </div>
      <Breadcrumb className="glass w-fit rounded-full px-4 py-2">
        <BreadcrumbList className="gap-1.5 sm:gap-1.5">
          <BreadcrumbItem>
            <BreadcrumbLink onClick={() => navigate("/admin")} className="flex items-center gap-1.5 cursor-pointer">
              <HouseIcon  className="size-4" aria-hidden="true" />
              หน้าแรก
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage onClick={() => navigate("/admin/profile")} className="font-semibold cursor-pointer">
              ตั้งค่าโปรไฟล์
            </BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <main className="relative isolate min-h-screen overflow-hidden">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
          <div className="absolute -bottom-40 left-1/2 h-175 w-275 -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse,rgba(52,211,153,0.28)_0%,rgba(52,211,153,0.15)_40%,transparent_75%)] blur-[90px]" />
        </div>
        <div className="mx-auto flex w-full flex-col gap-6 p-4">
          <span className="text-2xl text-brand font-medium">ตั้งค่าโปรไฟล์</span>
          <TabBar tabs={TABS} activeId={tab} onChange={setTab} />
          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
            {tab === "basic_info" && <BasicInfoSection />}
            {tab === "2fa" && <TwoFactorSection />}
          </div>
        </div>
      </main>
    </div>
  )
};