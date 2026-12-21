import { lazy, Suspense, useEffect, useState } from "react"
import {
  Activity,
  BarChart3,
  ChevronDown,
  Menu,
  Monitor,
  Moon,
  PanelLeft,
  RadioTower,
  Settings,
  Sun,
  SunMoon,
  Zap,
} from "lucide-react"
import { useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import Dashboard from "./Dashboard"
import DailyUsage from "./DailyUsage"
import { Skeleton } from "./Feedback"

const MQTTSettings = lazy(() => import("./MQTTSettings"))
const TariffSettings = lazy(() => import("./TariffSettings"))
const pages = [
  { id: "#monitor", label: "实时监控", icon: Activity },
  { id: "#usage", label: "用电统计", icon: BarChart3 },
]
const settings = [
  { id: "#settings/mqtt", label: "MQTT 配置", icon: RadioTower },
  { id: "#settings/tariff", label: "峰谷电配置", icon: SunMoon },
]
const allPages = [...pages, ...settings]

function ThemeSelect() {
  const { theme, setTheme } = useTheme()
  const Icon = { light: Sun, dark: Moon, system: Monitor }[theme]
  return (
    <label
      className="relative grid size-11 cursor-pointer place-items-center rounded-lg focus-within:ring-2 focus-within:ring-ring hover:bg-muted"
      title="切换主题"
    >
      <Icon size={18} aria-hidden />
      <select
        aria-label="主题"
        className="absolute inset-0 w-full cursor-pointer opacity-0"
        value={theme}
        onChange={(e) => setTheme(e.target.value as typeof theme)}
      >
        <option value="system">跟随系统</option>
        <option value="light">浅色</option>
        <option value="dark">深色</option>
      </select>
    </label>
  )
}

export default function App() {
  const [hash, setHash] = useState(location.hash)
  const [drawer, setDrawer] = useState(false)
  const [expanded, setExpanded] = useState(
    location.hash.startsWith("#settings")
  )
  const [preference, setPreference] = useState(() =>
    localStorage.getItem("power-monitor:sidebar")
  )
  const [wide, setWide] = useState(
    () => matchMedia("(min-width: 1280px)").matches
  )
  const open = preference === null ? wide : preference === "open"
  const current =
    allPages.find((item) => item.id === hash) ??
    (hash === "#settings" ? settings[0] : pages[0])
  const inSettings = settings.includes(current)
  useEffect(() => {
    const width = matchMedia("(min-width: 1280px)")
    const desktop = matchMedia("(min-width: 1024px)")
    function resize() {
      setWide(width.matches)
      setDrawer(false)
    }
    function navigate() {
      setHash(location.hash)
      if (location.hash.startsWith("#settings")) setExpanded(true)
      setDrawer(false)
      window.scrollTo(0, 0)
    }
    window.addEventListener("hashchange", navigate)
    width.addEventListener("change", resize)
    desktop.addEventListener("change", resize)
    return () => {
      window.removeEventListener("hashchange", navigate)
      width.removeEventListener("change", resize)
      desktop.removeEventListener("change", resize)
    }
  }, [])
  function link({ id, label, icon: Icon }: typeof current) {
    return (
      <a
        key={id}
        href={id}
        aria-current={current.id === id ? "page" : undefined}
        title={label}
        className="nav-link"
        onClick={() => setDrawer(false)}
      >
        <Icon aria-hidden size={18} />
        <span>{label}</span>
      </a>
    )
  }
  return (
    <div className="flex min-h-dvh">
      <aside className="rail" data-open={open}>
        <a className="brand" href="#monitor" aria-label="电力监控">
          <Zap size={32} fill="currentColor" />
          {open && "电力监控"}
        </a>
        <nav aria-label="主导航" className="grid gap-1">
          {pages.map(link)}
          {open ? (
            <>
              <button
                className="nav-link"
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
              >
                <Settings size={18} />
                设置
                <ChevronDown
                  className={expanded ? "ml-auto rotate-180" : "ml-auto"}
                  size={16}
                />
              </button>
              {expanded && (
                <div className="ml-5 grid gap-1 border-l pl-2">
                  {settings.map(link)}
                </div>
              )}
            </>
          ) : (
            settings.map(link)
          )}
        </nav>
      </aside>
      <div className="min-w-0 flex-1 pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
        <header className="flex min-h-14 items-center gap-2 border-b bg-card px-3 md:px-5">
          <Button
            variant="ghost"
            size="icon"
            className="hidden lg:flex"
            aria-expanded={open}
            aria-label={open ? "收起侧边栏" : "展开侧边栏"}
            onClick={() => {
              const next = open ? "closed" : "open"
              setPreference(next)
              localStorage.setItem("power-monitor:sidebar", next)
            }}
          >
            <PanelLeft />
          </Button>
          <h1 className="mr-auto text-base font-semibold">
            {inSettings ? "设置" : current.label}
          </h1>
          <ThemeSelect />
          <Sheet open={drawer} onOpenChange={setDrawer}>
            <SheetTrigger
              render={<Button variant="ghost" />}
              className="min-h-11 lg:hidden"
            >
              <Settings className="md:hidden" />
              <Menu className="hidden md:block" />
              <span className="md:hidden">{inSettings ? "切换" : "设置"}</span>
              <span className="hidden md:inline">菜单</span>
            </SheetTrigger>
            <SheetContent>
              <SheetTitle className="mb-4 flex h-11 items-center font-semibold">
                电力监控
              </SheetTitle>
              <nav className="grid gap-1" aria-label="页面导航">
                <div className="hidden md:contents">{pages.map(link)}</div>
                {settings.map(link)}
              </nav>
            </SheetContent>
          </Sheet>
        </header>
        {inSettings ? (
          <main className="mx-auto max-w-5xl p-3 sm:p-6">
            <Suspense fallback={<Skeleton />}>
              {current === settings[0] ? <MQTTSettings /> : <TariffSettings />}
            </Suspense>
          </main>
        ) : current === pages[0] ? (
          <Dashboard />
        ) : (
          <DailyUsage />
        )}
      </div>
      <nav className="bottom-nav" aria-label="主导航">
        {pages.map(link)}
      </nav>
    </div>
  )
}
