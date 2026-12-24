import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Check, EllipsisVertical, HouseIcon, Minus, SearchIcon, UserCheck, UserIcon, UserX } from "lucide-react";
import { listMembers, updateMember } from "@/api";
import { ListPagination } from "@/components/admin/ListPagination";
import { TabBar } from "@/components/admin/TabBar";
import { Alert, AlertDescription, AlertTitle } from "@/components/reui/alert";
import { Badge } from "@/components/reui/badge";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ROLE_LABELS, fullNameOf, initialOf } from "@/lib/member";

const PAGE_SIZE = 10;

const ACTION_TABS = [
  { id: "user_roles", label: "จัดการบทบาท" },
  { id: "user_permissions", label: "จัดการสิทธิ์การใช้งาน" },
  { id: "suspended_members", label: "ถูกระงับ" }, // ไม่ใช้ "suspended" เพราะ id ของปุ่มจะซ้ำกับ STATUS_TABS
];

const STATUS_TABS = [
  { id: "all", label: "ทั้งหมด" },
  { id: "active", label: "ใช้งานอยู่" },
  { id: "suspended", label: "ถูกระงับ" },
];

const PERMISSIONS = [
  { label: "อ่านเอกสารและคลังย้อนหลัง", roles: ["admin", "editor"] },
  { label: "อัปโหลดไฟล์และดึงไฟล์จาก Google Drive", roles: ["admin", "editor"] },
  { label: "เผยแพร่ ถอน และเลื่อนเวลาเผยแพร่", roles: ["admin", "editor"] },
  { label: "จัดการสมาชิกและบทบาท", roles: ["admin"] },
];

const LOAD_ERRORS = { forbidden: "หน้านี้ใช้ได้เฉพาะผู้ดูแลระบบ" };
const UPDATE_ERRORS = {
  cannot_edit_self: "แก้บทบาทหรือสถานะของตัวเองไม่ได้",
  not_found: "ไม่พบสมาชิกคนนี้แล้ว",
  forbidden: "เฉพาะผู้ดูแลระบบเท่านั้นที่แก้ไขสมาชิกได้",
};

const ROLE_FILTERS = { all: "ทุกบทบาท", ...ROLE_LABELS, none: "รอกำหนดบทบาท" };

const formatDate = (iso) =>
  new Date(iso).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" });

export default function MemberManagement() {
  const [tab, setTab] = useState(ACTION_TABS[0].id);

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
            <BreadcrumbPage className="font-semibold">จัดการสมาชิก</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <main className="flex flex-col gap-6 p-4">
        <header>
          <h1 className="text-2xl font-medium text-brand">จัดการสมาชิก</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            สมาชิกใหม่จะขึ้นในรายการเมื่อเข้าสู่ระบบด้วยบัญชีองค์กรครั้งแรก และใช้งานได้หลังจากกำหนดบทบาทให้
          </p>
        </header>

        <TabBar tabs={ACTION_TABS} activeId={tab} onChange={setTab} className="px-2 text-sm sm:px-3 sm:text-base" />
        <div id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`}>
          {tab === "user_roles" && <MemberList key="all" />}
          {tab === "user_permissions" && <PermissionTable />}
          {tab === "suspended_members" && <MemberList key="suspended" suspendedOnly />}
        </div>
      </main>
    </div>
  );
}

// รายชื่อสมาชิกจาก API suspendedOnly = เฉพาะบัญชีที่ถูกระงับ (ไม่มีแท็บสถานะ)
function MemberList({ suspendedOnly = false }) {
  const [status, setStatus] = useState(suspendedOnly ? "suspended" : "all");
  const [role, setRole] = useState("all");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState(""); // คำค้นที่ส่งไป API หลังหยุดพิมพ์
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [savingId, setSavingId] = useState(null);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let ignore = false; // กันผลของตัวกรองเก่ามาทับ
    setLoading(true);
    setError(null);
    listMembers(page, PAGE_SIZE, {
      ...(status !== "all" && { status }),
      ...(role !== "all" && { role }),
      ...(query && { q: query }),
    })
      .then((res) => {
        if (ignore) return;
        const last = Math.max(1, Math.ceil(res.total / PAGE_SIZE));
        if (page > last) return setPage(last);
        setData(res);
      })
      .catch((e) => !ignore && setError(e))
      .finally(() => !ignore && setLoading(false));
    return () => {
      ignore = true;
    };
  }, [page, status, role, query, refreshKey]);

  const changeStatus = (value) => {
    setStatus(value);
    setPage(1);
  };
  const changeRole = (value) => {
    setRole(value);
    setPage(1);
  };

  const save = async (id, changes) => {
    setSavingId(id);
    setSaveError("");
    try {
      await updateMember(id, changes);
    } catch (e) {
      setSaveError(UPDATE_ERRORS[e.message] ?? "บันทึกไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      setSavingId(null);
      setRefreshKey((k) => k + 1); // จำนวนในแท็บและแถวที่ไม่ตรงตัวกรองแล้วต้องอัปเดตด้วย
    }
  };

  const counts = data && { ...data.counts, all: data.counts.active + data.counts.suspended };
  const statusTabs = STATUS_TABS.map((t) => (counts ? { ...t, label: `${t.label} (${counts[t.id]})` } : t));
  const filtered = Boolean(query) || role !== "all" || (!suspendedOnly && status !== "all");
  const emptyMessage = filtered
    ? "ไม่พบสมาชิกที่ตรงกับตัวกรอง"
    : suspendedOnly ? "ไม่มีบัญชีที่ถูกระงับ" : "ยังไม่มีสมาชิก";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        {!suspendedOnly && (
          <TabBar tabs={statusTabs} activeId={status} onChange={changeStatus} className="px-2 text-sm sm:px-3" />
        )}
        <div className="ml-auto flex w-full gap-2 md:w-auto">
          <InputGroup className="md:w-72">
            <InputGroupAddon>
              <SearchIcon aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              aria-label="ค้นหาสมาชิก"
              placeholder="ค้นหาชื่อหรืออีเมล"
              maxLength={100}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </InputGroup>
          <Select items={ROLE_FILTERS} value={role} onValueChange={changeRole}>
            <SelectTrigger aria-label="กรองตามบทบาท" className="w-36 shrink-0">
              <SelectValue />
            </SelectTrigger>
            <RoleOptions roles={ROLE_FILTERS} />
          </Select>
        </div>
      </div>

      {saveError && (
        <Alert variant="destructive">
          <AlertTitle>{saveError}</AlertTitle>
        </Alert>
      )}

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>โหลดรายชื่อสมาชิกไม่สำเร็จ</AlertTitle>
          <AlertDescription>{LOAD_ERRORS[error.message] ?? "กรุณาลองใหม่"}</AlertDescription>
        </Alert>
      ) : (
        <section
          {...(!suspendedOnly && { id: `panel-${status}`, role: "tabpanel", "aria-labelledby": `tab-${status}` })}
          aria-busy={loading}
          className="glass overflow-x-auto rounded-2xl"
        >
          {!data ? (
            <div className="flex flex-col gap-4 p-5">
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : data.items.length === 0 ? (
            <p className="p-12 text-center text-sm text-muted-foreground">{emptyMessage}</p>
          ) : (
            <table className={`w-full min-w-176 text-left text-sm ${loading ? "opacity-60" : ""}`}>
              <thead className="border-b text-muted-foreground">
                <tr className="*:px-5 *:py-3 *:font-medium">
                  <th scope="col">สมาชิก</th>
                  <th scope="col">บทบาท</th>
                  <th scope="col">สถานะ</th>
                  <th scope="col">เข้าร่วมเมื่อ</th>
                  <th scope="col"><span className="sr-only">การจัดการ</span></th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.items.map((m) => (
                  <MemberRow
                    key={m.id}
                    member={m}
                    disabled={savingId !== null}
                    onUpdate={(changes) => save(m.id, changes)}
                  />
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {data && !error && (
        <ListPagination
          page={page}
          totalPages={Math.ceil(data.total / PAGE_SIZE)}
          onChange={setPage}
          disabled={loading}
        />
      )}
    </div>
  );
}

// สิทธิ์ผูกกับบทบาทใน backend จึงแสดงอย่างเดียว อยากเปลี่ยนสิทธิ์ของใครให้เปลี่ยนบทบาท
function PermissionTable() {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        สิทธิ์กำหนดตามบทบาท หากต้องการเปลี่ยนสิทธิ์ของสมาชิก ให้เปลี่ยนบทบาทในแท็บ “จัดการบทบาท”
      </p>
      <div className="glass overflow-x-auto rounded-2xl">
        <table className="w-full min-w-152 text-left text-sm">
          <thead className="border-b text-muted-foreground">
            <tr className="*:px-5 *:py-3 *:font-medium">
              <th scope="col">สิทธิ์การใช้งาน</th>
              {Object.entries(ROLE_LABELS).map(([role, label]) => (
                <th key={role} scope="col" className="text-center">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {PERMISSIONS.map(({ label, roles }) => (
              <tr key={label} className="*:px-5 *:py-4">
                <th scope="row" className="font-medium">{label}</th>
                {Object.keys(ROLE_LABELS).map((role) => {
                  const allowed = roles.includes(role);
                  const Icon = allowed ? Check : Minus;
                  return (
                    <td key={role}>
                      <Icon
                        aria-hidden="true"
                        className={`mx-auto size-5 ${allowed ? "text-brand" : "text-muted-foreground/50"}`}
                      />
                      <span className="sr-only">{allowed ? "ใช้ได้" : "ใช้ไม่ได้"}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RoleOptions({ roles }) {
  return (
    <SelectContent alignItemWithTrigger={false}>
      {Object.entries(roles).map(([value, label]) => (
        <SelectItem key={value} value={value}>{label}</SelectItem>
      ))}
    </SelectContent>
  );
}

// แก้บทบาทหรือระงับบัญชีของตัวเองไม่ได้ กันผู้ดูแลล็อกตัวเองออกจากระบบ
function MemberRow({ member, onUpdate, disabled }) {
  const name = fullNameOf(member);
  const label = name || member.email;
  const suspended = member.status === "suspended";

  return (
    <tr className="transition-colors *:px-5 *:py-3 hover:bg-brand/5">
      <td>
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-emerald-50 font-medium text-brand dark:bg-emerald-950"
          >
            {member.avatarUrl ? (
              <img src={member.avatarUrl} alt="" className="size-full object-cover" />
            ) : (
              initialOf(member) ?? <UserIcon className="size-5" />
            )}
          </span>
          <div className="min-w-0">
            <p className="flex items-center gap-2 font-medium">
              {name || "ยังไม่ได้ระบุชื่อ"}
              {member.isSelf && <Badge className="bg-brand/10 text-brand" radius="full">คุณ</Badge>}
            </p>
            <p className="text-muted-foreground">{member.email}</p>
          </div>
        </div>
      </td>
      <td>
        <Select
          items={ROLE_LABELS}
          value={member.role}
          onValueChange={(role) => role !== member.role && onUpdate({ role })}
          disabled={disabled || member.isSelf}
        >
          <SelectTrigger aria-label={`บทบาทของ ${label}`} className="w-36">
            <SelectValue placeholder="รอกำหนดบทบาท" />
          </SelectTrigger>
          <RoleOptions roles={ROLE_LABELS} />
        </Select>
      </td>
      <td>
        <Badge variant={suspended ? "destructive-light" : "success-light"} size="lg" radius="full">
          {suspended ? "ถูกระงับ" : "ใช้งานอยู่"}
        </Badge>
      </td>
      <td className="whitespace-nowrap text-muted-foreground">{formatDate(member.createdAt)}</td>
      <td className="text-right">
        {!member.isSelf && (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" disabled={disabled} aria-label={`จัดการ ${label}`} />}>
              <EllipsisVertical />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              {suspended ? (
                <DropdownMenuItem onClick={() => onUpdate({ status: "active" })}>
                  <UserCheck />
                  เปิดใช้งานอีกครั้ง
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem variant="destructive" onClick={() => onUpdate({ status: "suspended" })}>
                  <UserX />
                  ระงับบัญชี
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </td>
    </tr>
  );
}
