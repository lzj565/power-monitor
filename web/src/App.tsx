import type { HourlyDay } from "./HourlyHeatmap"
import { formatUsage, usageUnits, type UsageMetric } from "./time-of-use-display"
import { lazy, Suspense, useEffect, useRef, useState } from "react"
import {
  Activity,
  Zap,
  BarChart3,
  ChevronRight,
  PanelLeft,
  RadioTower,
  Settings,
  SunMoon,
  X,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"

export type Day = { date: string; energyKwh: number | null; status: DayStatus }
type UsageTotals = {
  peakKwh: number | null
  valleyKwh: number | null
  peakCost: number | null
  valleyCost: number | null
  totalCost: number | null
  coverage: number
}
export type UsageDay = UsageTotals & { date: string }
type TimeOfUse = {
  days: UsageDay[]
  total: UsageTotals
  peakStart: string
  peakEnd: string
  peakPrice: number
  valleyPrice: number
}

type Latest = { sampledAt: string } & Record<
  | "total"
  | "power"
  | "voltage"
  | "current"
  | "frequency"
  | "factor"
  | "apparent"
  | "reactive"
  | "temperature",
  number | null
>
type Summary = {
  latest: Latest | null
  tariffPeriod: "peak" | "valley" | null
  status: "empty" | "current" | "stale"
  today: Day
  yesterday: Day
}
type History = {
  days: Day[]
  counts: Record<Day["status"], number>
  availableKwh: number | null
  completeKwh: number | null
}
export type Point = { time: string; watts: number | null }

type DayStatus = "complete" | "partial" | "in_progress" | "missing"
const number = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 3 })
const display = (value?: number | null) =>
  value == null ? "—" : number.format(value)
const metrics = [
  ["电压", "voltage", "V"],
  ["电流", "current", "A"],
  ["频率", "frequency", "Hz"],
  ["功率因数", "factor", ""],
  ["视在功率", "apparent", "VA"],
  ["无功功率", "reactive", "var"],
  ["探头温度", "temperature", "°C"],
] as const

function useReading<T>(path: string) {
  const [state, setState] = useState<{
    path: string
    data?: T
    error?: boolean
  }>()
  useEffect(() => {
    const abort = new AbortController()
    let loading = false
    async function update() {
      if (loading) return
      loading = true
      try {
        const response = await fetch(path, {
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(10000)]),
        })
        if (!response.ok) throw new Error(String(response.status))
        const data: T = await response.json()
        if (!abort.signal.aborted) setState({ path, data })
      } catch {
        if (!abort.signal.aborted) setState({ path, error: true })
      } finally {
        loading = false
      }
    }
    void update()
    const timer = window.setInterval(update, 30000)
    return () => {
      abort.abort()
      clearInterval(timer)
    }
  }, [path])
  return state?.path === path ? state : undefined
}

const DailyChart = lazy(() =>
  import("./charts").then((module) => ({ default: module.DailyChart }))
)
const TimeOfUseChart = lazy(() =>
  import("./charts").then((module) => ({ default: module.TimeOfUseChart }))
)
const HourlyHeatmap = lazy(() => import("./HourlyHeatmap"))
const PowerChart = lazy(() =>
  import("./charts").then((module) => ({ default: module.PowerChart }))
)
const MQTTSettings = lazy(() => import("./MQTTSettings"))

const TariffSettings = lazy(() => import("./TariffSettings"))

const pages = [
  { id: "#monitor", label: "实时监控", icon: Activity },
  { id: "#usage", label: "用电统计", icon: BarChart3 },
]

const settingsPages = [
  { id: "#settings/mqtt", label: "MQTT 配置", icon: RadioTower },
  { id: "#settings/tariff", label: "峰谷电配置", icon: SunMoon },
] as const

const isSettingsPage = (hash: string) =>
  hash === "#settings" || settingsPages.some((page) => page.id === hash)

const navItem = "flex items-center gap-3 rounded-md px-3 py-2 text-sm text-sidebar-foreground hover:bg-sidebar-accent aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-medium aria-[current=page]:text-sidebar-accent-foreground"

export default function App() {
  const [hash, setHash] = useState(window.location.hash)
  const drawer = useRef<HTMLDialogElement>(null)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [settingsOpen, setSettingsOpen] = useState(() => isSettingsPage(window.location.hash))
  useEffect(() => {
    const navigate = () => {
      const next = window.location.hash
      setHash(next)
      if (isSettingsPage(next)) setSettingsOpen(true)
    }
    window.addEventListener("hashchange", navigate)
    return () => window.removeEventListener("hashchange", navigate)
  }, [])
  const currentPage = [...pages, ...settingsPages].find((item) => item.id === hash)
    ?? (hash === "#settings" ? settingsPages[0] : pages[0])
  const page = currentPage.id
  const inSettings = isSettingsPage(page)
  const navigation = (
    <nav aria-label="主导航" className="grid gap-1">
      {pages.map(({ id, label, icon: Icon }) => (
        <a
          key={id}
          href={id}
          aria-current={page === id ? "page" : undefined}
          onClick={() => drawer.current?.close()}
          className={navItem}
        >
          <Icon className="size-4" aria-hidden="true" />
          {label}
        </a>
      ))}
      <button
        type="button"
        aria-expanded={settingsOpen}
        onClick={() => setSettingsOpen((open) => !open)}
        className={`${navItem} group w-full text-left ${inSettings ? "font-medium" : ""}`}
      >
        <Settings className="size-4" aria-hidden="true" />
        设置
        <ChevronRight className="ml-auto size-4 transition-transform group-aria-expanded:rotate-90" aria-hidden="true" />
      </button>
      {settingsOpen && (
        <ul className="ml-5.5 grid gap-1 border-l border-sidebar-border pl-2">
          {settingsPages.map(({ id, label, icon: Icon }) => (
            <li key={id}>
              <a
                href={id}
                aria-current={page === id ? "page" : undefined}
                onClick={() => drawer.current?.close()}
                className={navItem}
              >
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                {label}
              </a>
            </li>
          ))}
        </ul>
      )}
    </nav>
  )
  return (
    <div className="flex min-h-dvh bg-sidebar [--header-height:3rem] [--sidebar-width:18rem]">
      <aside
        id="desktop-sidebar"
        className={`sticky top-0 hidden h-dvh w-(--sidebar-width) shrink-0 overflow-y-auto p-4 text-sidebar-foreground ${sidebarOpen ? "md:block" : ""}`}
      >
        <a href="#monitor" className="mb-5 flex items-center gap-3 rounded-md px-2 py-1 text-sm font-semibold hover:bg-sidebar-accent">
          <span className="grid size-8 place-items-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
            <Zap className="size-4" aria-hidden="true" />
          </span>
          电力监控
        </a>
        {navigation}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col bg-background md:m-2 md:rounded-xl md:border md:shadow-xs">
        <header className="flex h-(--header-height) shrink-0 items-center gap-3 border-b px-4 sm:px-6">
          <button
            type="button"
            aria-label="打开导航"
            aria-haspopup="dialog"
            className="grid size-8 place-items-center rounded-md hover:bg-muted md:hidden"
            onClick={() => drawer.current?.showModal()}
          >
            <PanelLeft className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={sidebarOpen ? "收起侧边栏" : "展开侧边栏"}
            aria-expanded={sidebarOpen}
            aria-controls="desktop-sidebar"
            className="hidden size-8 place-items-center rounded-md hover:bg-muted md:grid"
            onClick={() => setSidebarOpen((open) => !open)}
          >
            <PanelLeft className="size-4" aria-hidden="true" />
          </button>
          <span aria-hidden="true" className="h-4 border-l" />
          {inSettings && <span className="text-sm text-muted-foreground">设置 /</span>}
          <span className="text-sm font-medium">{currentPage.label}</span>
        </header>
        <dialog
          ref={drawer}
          aria-label="导航菜单"
          className="fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-60 border-r bg-sidebar p-4 text-sidebar-foreground backdrop:bg-black/40"
        >
          <form
            method="dialog"
            className="mb-4 flex items-center justify-between"
          >
            <span className="font-semibold">电力监控</span>
            <button
              type="submit"
              aria-label="关闭导航"
              className="rounded-md p-2"
            >
              <X className="size-4" />
            </button>
          </form>
          {navigation}
        </dialog>
        {page === "#usage" ? (
          <DailyUsage />
        ) : inSettings ? (
          <SettingsPage tariff={page === "#settings/tariff"} title={currentPage.label} />
        ) : (
          <Dashboard />
        )}
      </div>
    </div>
  )
}

function SettingsPage({ tariff, title }: { tariff: boolean; title: string }) {
  return (
    <main className="mx-auto w-full min-w-0 max-w-5xl space-y-5 px-4 py-8 sm:px-8">
      <h1 className="sr-only">{title}</h1>
      <Suspense fallback={<Empty>正在加载设置</Empty>}>
        {tariff ? <TariffSettings /> : <MQTTSettings />}
      </Suspense>
    </main>
  )
}

function MetricCards({ cards }: {
  cards: { label: string; value: string; unit: string; badge: string }[]
}) {
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {cards.map(({ label, value, unit, badge }) => (
        <Card key={label} className="min-w-0 gap-3 bg-linear-to-b from-card to-muted/40 py-4">
          <CardHeader className="flex flex-wrap items-start justify-between gap-2 px-3 sm:px-4">
            <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
            <Badge variant="outline">{badge}</Badge>
          </CardHeader>
          <CardContent className="flex flex-wrap items-baseline gap-x-1.5 px-3 sm:px-4">
            <strong className="text-2xl font-semibold tracking-tight tabular-nums">{value}</strong>
            <span className="text-xs text-muted-foreground">{unit}</span>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

function Dashboard() {
  const overview = useReading<Summary>("/api/summary")
  const power = useReading<Point[]>("/api/power/today")
  const hourly = useReading<HourlyDay[]>("/api/energy/hourly")
  const summary = overview?.data
  const latest = summary?.latest
  const dayBadges = { complete: "完整", partial: "部分数据", in_progress: "进行中", missing: "缺失" }
  const readingBadge = (value: number | null | undefined) =>
    value == null ? "暂无读数" : summary?.status === "stale" ? "数据未更新" : "采样正常"
  const cards = [
    { label: "今日用电", value: display(summary?.today.energyKwh), unit: "kWh", badge: summary ? dayBadges[summary.today.status] : "—" },
    { label: "昨日用电", value: display(summary?.yesterday.energyKwh), unit: "kWh", badge: summary ? dayBadges[summary.yesterday.status] : "—" },
    { label: "电表累计", value: display(latest?.total), unit: "kWh", badge: readingBadge(latest?.total) },
    { label: "最新有功功率", value: display(latest?.power), unit: "W", badge: readingBadge(latest?.power) },
  ]
  return (
    <main className="mx-auto w-full min-w-0 max-w-7xl space-y-5 px-4 py-8 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b pb-5">
        <h1 className="flex items-center gap-3 text-2xl font-semibold tracking-tight">
          <Activity className="size-6 text-muted-foreground" />
          实时监控
        </h1>
        <div
          className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"
          aria-live="polite"
        >
          {summary && (
            <Badge variant={summary.tariffPeriod === "peak" ? "secondary" : "outline"}>
              {summary.tariffPeriod === "peak"
                ? "当前峰段"
                : summary.tariffPeriod === "valley"
                  ? "当前谷段"
                  : "峰谷状态不可用"}
            </Badge>
          )}
          {latest && (
            <time dateTime={latest.sampledAt}>
              最后采样 {latest.sampledAt.slice(0, 19).replace("T", " ")}
            </time>
          )}
          <Badge
            variant={summary?.status === "current" ? "default" : "outline"}
          >
            {overview?.error
              ? "读数加载失败"
              : summary?.status === "current"
                ? "采样正常"
                : summary?.status === "stale"
                  ? "数据未更新"
                  : summary
                    ? "等待数据"
                    : "正在加载"}
          </Badge>
        </div>
      </header>

      <MetricCards cards={cards} />

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle>今日功率</CardTitle>
          <CardDescription>有功功率（W） · 电表本地时间</CardDescription>
        </CardHeader>
        <CardContent>
          {power?.data?.length ? (
            <Suspense fallback={<Empty>正在加载图表</Empty>}>
              <PowerChart data={power.data} />
            </Suspense>
          ) : (
            <Empty>
              {power?.error
                ? "功率数据加载失败"
                : power
                  ? "今日暂无功率采样"
                  : "正在加载"}
            </Empty>
          )}
        </CardContent>
      </Card>

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle>每小时用电</CardTitle>
          <CardDescription>近 7 天 · 用电量（kWh） · 应用本地时间</CardDescription>
        </CardHeader>
        <CardContent>
          {hourly?.data?.some((day) => day.hours.some((hour) => hour.status === "available")) ? (
            <Suspense fallback={<Empty>正在加载热力图</Empty>}>
              <HourlyHeatmap days={hourly.data} />
            </Suspense>
          ) : (
            <Empty>{hourly?.error ? "小时用电加载失败" : hourly ? "近 7 天暂无小时用电数据" : "正在加载"}</Empty>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>最新读数</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-7">
            {metrics.map(([label, key, unit]) => (
              <div key={key}>
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="mt-1 font-medium tabular-nums">
                  {display(latest?.[key])} {unit}
                </dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
    </main>
  )
}

function DailyUsage() {
  const [days, setDays] = useState("7")
  const history = useReading<History>("/api/energy/daily?days=" + days)
  const timeOfUse = useReading<TimeOfUse>("/api/energy/time-of-use?days=" + days)
  const recent = history?.data
  const tariff = timeOfUse?.data?.total
  const peak = tariff?.peakKwh
  const valley = tariff?.valleyKwh
  const combined = peak != null && valley != null ? peak + valley : 0
  const share = (value: number | null | undefined) =>
    combined > 0 && value != null ? `${Math.round(value / combined * 100)}%` : "—"
  const totals = [
    { label: "累计用电", value: display(recent?.availableKwh), unit: "kWh", badge: recent ? `完整 ${recent.counts.complete} 天` : "—" },
    { label: "峰段电量", value: display(peak), unit: "kWh", badge: share(peak) },
    { label: "谷段电量", value: display(valley), unit: "kWh", badge: share(valley) },
    { label: "估算电费", value: formatUsage(tariff?.totalCost ?? null, "cost"), unit: "元", badge: "第一档估算" },
  ]

  return (
    <main className="mx-auto w-full min-w-0 max-w-7xl space-y-5 px-4 py-8 sm:px-8">
      <h1 className="flex items-center gap-3 border-b pb-5 text-2xl font-semibold tracking-tight">
        <BarChart3 className="size-6 text-muted-foreground" aria-hidden="true" />
        用电统计
      </h1>
      <MetricCards cards={totals} />
      <Card className="min-w-0">
        <CardHeader className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid gap-1">
            <CardTitle>每日用电</CardTitle>
            <CardDescription>完整日合计 {display(recent?.completeKwh)} kWh</CardDescription>
          </div>
          <Tabs value={days} onValueChange={setDays} aria-label="用电统计范围">
            <TabsList>
              <TabsTrigger value="7">近 7 天</TabsTrigger>
              <TabsTrigger value="30">近 30 天</TabsTrigger>
            </TabsList>
          </Tabs>
        </CardHeader>
        <CardContent>
          {recent?.availableKwh != null ? (
            <Suspense fallback={<Empty>正在加载图表</Empty>}>
              <DailyChart days={recent.days} />
            </Suspense>
          ) : (
            <Empty>
              {history?.error
                ? "用电数据加载失败"
                : history
                  ? "暂无用电数据"
                  : "正在加载"}
            </Empty>
          )}
          {recent && (
            <p className="mt-2 text-xs text-muted-foreground">
              完整 {recent.counts.complete} 天 · 部分 {recent.counts.partial} 天
              · 进行中 {recent.counts.in_progress} 天 · 缺失{" "}
              {recent.counts.missing} 天
            </p>
          )}
        </CardContent>
      </Card>
      <TimeOfUseCard reading={timeOfUse} metric="energy" />
      <TimeOfUseCard reading={timeOfUse} metric="cost" />
    </main>
  )
}

function TimeOfUseCard({
  reading,
  metric,
}: {
  reading: ReturnType<typeof useReading<TimeOfUse>>
  metric: UsageMetric
}) {
  const usage = reading?.data
  const total = usage?.total
  const hasData = total != null && total.peakKwh != null && total.valleyKwh != null
  const peak = (metric === "energy" ? total?.peakKwh : total?.peakCost) ?? null
  const valley = (metric === "energy" ? total?.valleyKwh : total?.valleyCost) ?? null
  const combined = metric === "cost"
    ? total?.totalCost ?? null
    : peak != null && valley != null ? peak + valley : null
  const unit = usageUnits[metric]

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>{metric === "energy" ? "峰谷电量" : "峰谷电费"}</CardTitle>
        {hasData && (
          <CardDescription>
            峰段 {formatUsage(peak, metric)} {unit} · 谷段 {formatUsage(valley, metric)} {unit}
            {" · 合计 "}{formatUsage(combined, metric)} {unit}
          </CardDescription>
        )}
        {usage && metric === "cost" && (
          <CardDescription>
            按当前第一档单价估算 · 峰段 {usage.peakStart}–{usage.peakEnd}，{usage.peakPrice} 元/kWh
            · 谷段 {usage.valleyPrice} 元/kWh
          </CardDescription>
        )}
      </CardHeader>
      <CardContent>
        {usage && hasData ? (
          <>
            <Suspense fallback={<Empty>正在加载图表</Empty>}>
              <TimeOfUseChart days={usage.days} metric={metric} />
            </Suspense>
            <p className="mt-2 text-xs text-muted-foreground">
              数据覆盖率 {(usage.total.coverage * 100).toFixed(1)}%
              {usage.total.coverage < 1 && " · 仅统计有效采样区间"}
            </p>
          </>
        ) : (
          <Empty>{reading?.error ? "峰谷统计加载失败" : usage ? "暂无有效峰谷采样" : "正在加载"}</Empty>
        )}
      </CardContent>
    </Card>
  )
}

function Empty({ children }: { children: string }) {
  return (
    <div className="grid h-56 place-items-center rounded-lg border border-dashed text-sm text-muted-foreground">
      {children}
    </div>
  )
}
