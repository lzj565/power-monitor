import { useState, useEffect } from "react"
import { CheckCircle2, CircleAlert } from "lucide-react"
import { Button } from "@/components/ui/button"

export function Skeleton() {
  return (
    <div
      role="status"
      aria-label="正在加载"
      className="min-h-28 flex-1 rounded-xl bg-muted motion-safe:animate-pulse"
    />
  )
}

export function Empty({ children }: { children: string }) {
  if (children.startsWith("正在加载")) return <Skeleton />
  return (
    <div className="grid min-h-36 place-items-center rounded-lg bg-muted/50 px-3 text-sm text-muted-foreground">
      {children}
    </div>
  )
}

export function Alert({
  children,
  retry,
}: {
  children: React.ReactNode
  retry?: () => void
}) {
  return (
    <div
      role="alert"
      className="flex items-center gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
    >
      <CircleAlert className="size-4 shrink-0" />
      <span className="wrap-anywhere">{children}</span>
      {retry && (
        <Button
          className="ml-auto"
          variant="outline"
          onClick={retry}
          type="button"
        >
          重试
        </Button>
      )}
    </div>
  )
}

export function Toast({ children }: { children: string }) {
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    const timer = setTimeout(() => setVisible(false), 3500)
    return () => clearTimeout(timer)
  }, [])
  return visible ? (
    <div
      role="status"
      className="fixed bottom-24 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-xl border bg-card px-4 py-3 whitespace-nowrap shadow-lg md:bottom-8"
    >
      <CheckCircle2 size={18} className="text-success" />
      {children}
    </div>
  ) : null
}
