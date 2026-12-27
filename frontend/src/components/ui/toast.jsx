import { Toast } from "@base-ui/react/toast"
import { CircleAlert, CircleCheck, Loader2, TriangleAlert, X } from "lucide-react"

const manager = Toast.createToastManager()

// timeout 0 = ค้างไว้จนกว่าจะกดปิด (loading ค้างเสมอจนกว่าจะเปลี่ยนชนิดหรือถูกปิด)
const TYPES = {
  success: { icon: CircleCheck, iconClass: "text-success", timeout: 4000 },
  warning: { icon: TriangleAlert, iconClass: "text-warning", timeout: 8000 },
  error: { icon: CircleAlert, iconClass: "text-destructive", timeout: 8000, priority: "high" },
  loading: { icon: Loader2, iconClass: "animate-spin text-brand", timeout: 0 },
}

// ส่งค่าครบทุกครั้ง เพราะ id เดิมจะถูกเขียนทับแบบ merge ค่าที่ไม่ส่งจะค้างจากครั้งก่อน
const show = (type) => (title, { id, description, timeout = TYPES[type].timeout } = {}) =>
  manager.add({ id, type, title, description, timeout, priority: TYPES[type].priority ?? "low" })

// แจ้งผลของการกระทำ เรียกได้จากทุกที่ ส่ง id เดิมเพื่ออัปเดตอันที่แสดงอยู่
// error ที่ต้องแก้ในฟอร์ม/dialog ให้แสดงในหน้าแทน ส่วนโหลดข้อมูลไม่สำเร็จใช้ <LoadFailed>
const toast = {
  success: show("success"),
  warning: show("warning"),
  error: show("error"),
  loading: show("loading"),
  close: manager.close,
}

function Toaster() {
  return (
    <Toast.Provider toastManager={manager}>
      <Toast.Portal>
        <Toast.Viewport
          aria-label="การแจ้งเตือน"
          className="fixed right-4 bottom-4 z-60 flex w-[calc(100%-2rem)] max-w-sm flex-col-reverse gap-2 outline-none"
        >
          <ToastList />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  )
}

function ToastList() {
  const { toasts } = Toast.useToastManager()
  return toasts.map((item) => {
    const { icon: Icon, iconClass } = TYPES[item.type]
    return (
      <Toast.Root
        key={item.id}
        toast={item}
        swipeDirection="right"
        className="translate-x-(--toast-swipe-movement-x) rounded-xl bg-popover text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-none transition duration-200 focus-visible:ring-2 focus-visible:ring-brand/50 data-ending-style:translate-x-full data-ending-style:opacity-0 data-limited:hidden data-starting-style:translate-y-4 data-starting-style:opacity-0 data-swiping:transition-none motion-reduce:transition-none"
      >
        <Toast.Content className="flex items-start gap-3 p-4">
          <Icon className={`mt-0.5 size-4 shrink-0 ${iconClass}`} aria-hidden="true" />
          <div className="min-w-0 flex-1 wrap-break-word">
            <Toast.Title className="font-medium" />
            <Toast.Description className="mt-0.5 max-h-40 overflow-y-auto whitespace-pre-line text-muted-foreground" />
          </div>
          <Toast.Close
            aria-label="ปิดการแจ้งเตือน"
            className="-m-1 shrink-0 cursor-pointer rounded-md p-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50"
          >
            <X className="size-4" aria-hidden="true" />
          </Toast.Close>
        </Toast.Content>
      </Toast.Root>
    )
  })
}

export { Toaster, toast }
