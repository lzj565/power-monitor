import { Dialog } from "@base-ui/react/dialog"
import { X } from "lucide-react"

import { Button } from "@/components/ui/button"

const Sheet = Dialog.Root
const SheetTrigger = Dialog.Trigger
const SheetTitle = Dialog.Title

function SheetContent({ children }: { children: React.ReactNode }) {
  return (
    <Dialog.Portal>
      <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/40 transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none" />
      <Dialog.Popup className="fixed inset-y-0 right-0 z-50 w-64 max-w-full overflow-y-auto border-l bg-sidebar p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] pr-[max(1rem,env(safe-area-inset-right))] text-sidebar-foreground shadow-lg transition-transform data-ending-style:translate-x-full data-starting-style:translate-x-full motion-reduce:transition-none">
        <Dialog.Close
          render={<Button variant="ghost" size="icon" />}
          aria-label="关闭设置"
          className="absolute top-[max(1rem,env(safe-area-inset-top))] right-[max(1rem,env(safe-area-inset-right))] size-11"
        >
          <X aria-hidden="true" />
        </Dialog.Close>
        {children}
      </Dialog.Popup>
    </Dialog.Portal>
  )
}

export { Sheet, SheetContent, SheetTitle, SheetTrigger }
