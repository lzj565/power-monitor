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
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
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

function useReading<T>(path: string, refreshMs = 30000) {
  const [state, setState] = useState<{
    path: string
    data?: T
    error?: boolean
    updatedAt?: number
  }>()
  useEffect(() => {
    if (!path) return
    const abort = new AbortController()
    let loading = false
    async function update() {
      if (loading || document.hidden) return
      loading = true
      try {
        const response = await fetch(path, {
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(10000)]),
        })
        if (!response.ok) throw new Error(String(response.status))
        const data: T = await response.json()
        if (!abort.signal.aborted) setState({ path, data, updatedAt: Date.now() })
      } catch {
        if (!abort.signal.aborted) setState(old => ({ ...(old?.path === path ? old : {}), path, error: true }))
      } finally {
        loading = false
      }
    }
    void update()
    const timer = window.setInterval(update, refreshMs)
    document.addEventListener("visibilitychange", update)
    window.addEventListener("online", update)
    return () => {
      abort.abort()
      clearInterval(timer)
      document.removeEventListener("visibilitychange", update)
      window.removeEventListener("online", update)
    }
  }, [path, refreshMs])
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
  const content = useRef<HTMLDivElement>(null)
  const [hash, setHash] = useState(window.location.hash)
  const [mobileSettingsOpen, setMobileSettingsOpen] = useState(false)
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
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 48rem) and (pointer: fine), (min-width: 48rem) and (min-height: 36rem)")
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) setMobileSettingsOpen(false)
    }
    desktop.addEventListener("change", closeOnDesktop)
    return () => desktop.removeEventListener("change", closeOnDesktop)
  }, [])
  const currentPage = [...pages, ...settingsPages].find((item) => item.id === hash)
    ?? (hash === "#settings" ? settingsPages[0] : pages[0])
  const page = currentPage.id
  useEffect(() => {
    content.current?.scrollTo(0, 0)
  }, [page])
  const inSettings = isSettingsPage(page)
  const navigation = (
    <nav aria-label="主导航" className="grid gap-1">
      {pages.map(({ id, label, icon: Icon }) => (
        <a
          key={id}
          href={id}
          aria-current={page === id ? "page" : undefined}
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
    <div className="flex h-dvh flex-col overflow-hidden bg-sidebar desktop-nav:h-auto desktop-nav:min-h-dvh desktop-nav:flex-row desktop-nav:overflow-visible [--header-height:3rem] [--sidebar-width:18rem] [--mobile-nav-height:3.75rem]">
      <aside
        id="desktop-sidebar"
        className={`sticky top-0 hidden h-dvh w-(--sidebar-width) shrink-0 overflow-y-auto p-4 text-sidebar-foreground ${sidebarOpen ? "desktop-nav:block" : ""}`}
      >
        <a href="#monitor" className="mb-5 flex items-center gap-3 rounded-md px-2 py-1 text-sm font-semibold hover:bg-sidebar-accent">
          <span className="grid size-8 place-items-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
            <Zap className="size-4" aria-hidden="true" />
          </span>
          电力监控
        </a>
        {navigation}
      </aside>
      <div ref={content} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-background desktop-nav:overflow-visible desktop-nav:m-2 desktop-nav:rounded-xl desktop-nav:border desktop-nav:shadow-xs">
        <header className="flex h-(--header-height) shrink-0 items-center gap-3 border-b px-4 sm:px-6">
          <button
            type="button"
            aria-label={sidebarOpen ? "收起侧边栏" : "展开侧边栏"}
            aria-expanded={sidebarOpen}
            aria-controls="desktop-sidebar"
            className="hidden size-8 place-items-center rounded-md hover:bg-muted desktop-nav:grid"
            onClick={() => setSidebarOpen((open) => !open)}
          >
            <PanelLeft className="size-4" aria-hidden="true" />
          </button>
          <span aria-hidden="true" className="hidden h-4 border-l desktop-nav:block" />
          {inSettings && <span className="text-sm text-muted-foreground">设置 /</span>}
          <span className="text-sm font-medium">{currentPage.label}</span>
          <Sheet open={mobileSettingsOpen} onOpenChange={setMobileSettingsOpen}>
            <SheetTrigger
              render={<Button variant="ghost" />}
              className="ml-auto h-11 desktop-nav:hidden"
            >
              <Settings aria-hidden="true" />
              设置
            </SheetTrigger>
            <SheetContent>
              <SheetTitle className="mb-4 flex h-11 items-center pr-12 font-semibold">设置</SheetTitle>
              <nav aria-label="设置导航" className="grid gap-1">
                {settingsPages.map(({ id, label, icon: Icon }) => (
                  <a
                    key={id}
                    href={id}
                    aria-current={page === id ? "page" : undefined}
                    onClick={() => setMobileSettingsOpen(false)}
                    className={`${navItem} min-h-11`}
                  >
                    <Icon className="size-4" aria-hidden="true" />
                    {label}
                  </a>
                ))}
              </nav>
            </SheetContent>
          </Sheet>
        </header>
        {page === "#usage" ? (
          <DailyUsage />
        ) : inSettings ? (
          <SettingsPage tariff={page === "#settings/tariff"} title={currentPage.label} />
        ) : (
          <Dashboard />
        )}
      </div>
      <nav
        aria-label="主导航"
        className="shrink-0 border-t bg-background pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] desktop-nav:hidden"
      >
        <div className="grid h-[calc(var(--mobile-nav-height)-1px)] grid-cols-2 gap-2 px-3 py-1.5">
          {pages.map(({ id, label, icon: Icon }) => (
            <a
              key={id}
              href={id}
              aria-current={page === id ? "page" : undefined}
              className={buttonVariants({
                variant: "ghost",
                className: "h-full min-h-11 flex-col gap-0.5 text-xs text-muted-foreground aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground",
              })}
            >
              <Icon className="size-5" aria-hidden="true" />
              {label}
            </a>
          ))}
        </div>
      </nav>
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

function MetricCards({ cards, singleRow = false }: {
  cards: { label: string; shortLabel?: string; shortBadge?: string; value: string; unit: string; badge: string }[]
  singleRow?: boolean
}) {
  return (
    <div className={singleRow
      ? "grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3"
      : "grid grid-cols-2 gap-3 sm:grid-cols-3"}>
      {cards.map(({ label, shortLabel, shortBadge, value, unit, badge }) => (
        <Card key={label} className={`min-w-0 bg-linear-to-b from-card to-muted/40 ${singleRow ? "@container gap-2 py-2 sm:gap-3 sm:py-4" : "gap-3 py-4"}`}>
          <CardHeader className={singleRow
            ? "flex flex-nowrap items-center justify-between gap-px px-0.5 @min-[10rem]:gap-2 @min-[10rem]:px-3"
            : "flex flex-wrap items-start justify-between gap-2 px-3 sm:px-4"}>
            <CardTitle className={`font-medium text-muted-foreground ${singleRow ? "text-[10px] whitespace-nowrap @min-[10rem]:text-xs @min-[11rem]:text-sm" : "text-sm"}`}>
              {shortLabel ? (
                <>
                  <span className="sr-only @min-[10rem]:not-sr-only">{label}</span>
                  <span aria-hidden="true" className="@min-[10rem]:hidden">{shortLabel}</span>
                </>
              ) : label}
            </CardTitle>
            {(!singleRow || badge) && (
              <Badge variant="outline" className={singleRow ? "h-auto px-0 text-[9px] leading-tight @min-[10rem]:px-1 @min-[10rem]:text-[10px] @min-[11rem]:px-2 @min-[11rem]:text-xs" : undefined}>
                {shortBadge ? (
                  <>
                    <span className="sr-only @min-[10rem]:not-sr-only">{badge}</span>
                    <span aria-hidden="true" className="@min-[10rem]:hidden">{shortBadge}</span>
                  </>
                ) : badge}
              </Badge>
            )}
          </CardHeader>
          <CardContent className={`flex flex-wrap items-baseline gap-x-1.5 ${singleRow ? "mt-auto px-1.5 sm:px-4" : "px-3 sm:px-4"}`}>
            <strong className={`font-semibold tracking-tight tabular-nums ${singleRow ? "min-w-0 text-base wrap-anywhere sm:text-2xl" : "text-2xl"}`}>{value}</strong>
            <span className="text-xs text-muted-foreground">{unit}</span>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

function RefreshStatus({
  reading,
}: {
  reading?: { error?: boolean; updatedAt?: number }
}) {
  if (!reading?.error) return null
  if (!reading.updatedAt) return <p role="status" className="text-sm text-muted-foreground">加载失败，页面将自动重试。</p>
  return (
    <p role="status" className="text-sm text-muted-foreground">
      刷新失败，显示 {new Date(reading.updatedAt).toLocaleTimeString("zh-CN")}{" "}
      获取的数据，正在重试。
    </p>
  )
}

function PowerDetail({ history = false }: { history?: boolean }) {
  const [range, setRange] = useState("1")
  const [liveRange, setLiveRange] = useState("6h")
  const multiDay = history && range !== "1"
  const quarterHourAverage = history && range === "1"
  const [curve, setCurve] = useChartPreference("today-power", "natural", "linear")
  const smooth = !history && curve === "natural"
  const reading = useReading<Point[]>("/api/power/history?range=" + (history ? range : liveRange))
  const points = reading?.data
  const maximum = points?.reduce<Point | undefined>(
    (max, point) =>
      point.watts != null && (!max || point.watts > max.watts!) ? point : max,
    undefined
  )
  return (
    <Card className="min-w-0">
      <CardHeader className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle>{history ? "功率历史" : "功率趋势"}</CardTitle>
          <CardDescription>
            电表本地时间 · {multiDay ? "每 1h 最高功率" : quarterHourAverage ? "15 分钟平均功率" : smooth ? "15 分钟最高功率" : "原始采样"}
            {maximum &&
              ` · 最高 ${display(maximum.watts)} W（${maximum.time.slice(5, history ? 19 : 16).replace("T", " ")}）`}
          </CardDescription>
        </div>
        {!history && (
          <Tabs value={curve} onValueChange={setCurve}>
            <TabsList aria-label="功率统计口径">
              <TabsTrigger value="linear">原始采样</TabsTrigger>
              <TabsTrigger value="natural">15 分钟最高功率</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
        <select className="rounded-md border bg-background px-2 py-1 text-sm sm:hidden"
          aria-label={history ? "功率历史范围" : "功率趋势范围"}
          value={history ? range : liveRange}
          onChange={event => (history ? setRange : setLiveRange)(event.target.value)}>
          {(history ? ["1", "3", "7", "30"] : ["6h", "12h", "24h"]).map(value =>
            <option key={value} value={value}>近 {value}{history ? " 天" : ""}</option>
          )}
        </select>
        {!history && (
          <Tabs className="hidden sm:flex" value={liveRange} onValueChange={setLiveRange} aria-label="功率趋势范围">
            <TabsList>
              <TabsTrigger value="6h">近 6h</TabsTrigger>
              <TabsTrigger value="12h">近 12h</TabsTrigger>
              <TabsTrigger value="24h">近 24h</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
        {history && (
          <Tabs className="hidden sm:flex"
            value={range}
            onValueChange={setRange}
            aria-label="功率历史范围"
          >
            <TabsList>
              <TabsTrigger value="1">近 1 天</TabsTrigger>
              <TabsTrigger value="3">近 3 天</TabsTrigger>
              <TabsTrigger value="7">近 7 天</TabsTrigger>
              <TabsTrigger value="30">近 30 天</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
      </CardHeader>
      <CardContent>
        <RefreshStatus reading={reading} />
        {points && points.some((point) => point.watts != null) ? (
          <Suspense fallback={<Empty>正在加载图表</Empty>}>
            <PowerChart data={points} multiDay={multiDay} hourlyPeak={multiDay} quarterHourAverage={quarterHourAverage} smooth={smooth} maxTicks={history ? 5 : 4} />
          </Suspense>
        ) : (
          <Empty>
            {reading?.error
              ? "功率数据加载失败"
              : reading
                ? "该时段暂无功率采样"
                : "正在加载"}
          </Empty>
        )}
      </CardContent>
    </Card>
  )
}

function Dashboard() {
  const overview = useReading<Summary>("/api/summary")
  const hourly = useReading<HourlyDay[]>("/api/energy/hourly")
  const summary = overview?.data
  const latest = summary?.latest
  const dayBadges = { complete: "完整", partial: "部分数据", in_progress: "进行中", missing: "缺失" }
  const readingBadge = (value: number | null | undefined) =>
    value == null ? "暂无读数" : overview?.error || summary?.status === "stale" ? "数据未更新" : "采样正常"
  const cards = [
    { label: "今日用电", value: display(summary?.today.energyKwh), unit: "kWh", badge: summary ? dayBadges[summary.today.status] : "—" },
    { label: "昨日用电", value: display(summary?.yesterday.energyKwh), unit: "kWh", badge: summary ? dayBadges[summary.yesterday.status] : "—" },
    { label: "电表累计", value: display(latest?.total), unit: "kWh", badge: readingBadge(latest?.total) },
  ]
  return (
    <main className="mx-auto w-full min-w-0 max-w-7xl space-y-5 px-4 py-8 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b pb-5">
        <h1 className="flex items-center gap-3 text-2xl font-semibold tracking-tight">
          <Activity className="size-6 text-muted-foreground" />
          最新有功功率 {display(latest?.power)} W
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

      <RefreshStatus reading={overview}/>
      <MetricCards cards={cards} />

      <PowerDetail />

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle>每 1h 用电</CardTitle>
          <CardDescription>近 7 天 · 用电量（kWh） · 应用本地时间</CardDescription>
        </CardHeader>
        <CardContent>
          <RefreshStatus reading={hourly}/>
          {hourly?.data?.some((day) => day.hours.some((hour) => hour.status === "available")) ? (
            <Suspense fallback={<Empty>正在加载热力图</Empty>}>
              <HourlyHeatmap days={hourly.data} />
            </Suspense>
          ) : (
            <Empty>{hourly?.error ? "1h 用电加载失败" : hourly ? "近 7 天暂无 1h 用电数据" : "正在加载"}</Empty>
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


function useChartPreference<T extends string>(chartId: string, defaultChart: T, alternateChart: T) {
  const key = "power-monitor:chart:" + chartId
  const [chart, setChart] = useState<T>(() => {
    try {
      const saved = window.localStorage.getItem(key)
      if (saved === alternateChart) return alternateChart
    } catch {
      // Storage may be unavailable in this browser context.
    }
    return defaultChart
  })

  function selectChart(value: string) {
    if (value !== defaultChart && value !== alternateChart) return
    setChart(value === alternateChart ? alternateChart : defaultChart)
    try {
      window.localStorage.setItem(key, value)
    } catch {
      // Keep the selection for this page even if it cannot be saved.
    }
  }

  return [chart, selectChart] as const
}

function DailyUsage() {
  const [days, setDays] = useState("1")
  const [chart, setChart] = useChartPreference("history", "line", "bar")
  const yearly = days === "year"
  const intraday = days === "1" || days === "3"
  const intervals = useReading<{start:string;end:string;energyKwh:number|null;coverage:number;inProgress:boolean}[]>(intraday ? "/api/energy/intervals?days=" + days : "")
  const months = useReading<MonthEnergy[]>(yearly ? "/api/energy/months" : "")
  const currentMonth = useReading<History>("/api/energy/daily?days=month", 120000)
  const history = useReading<History>(yearly || intraday ? "" : "/api/energy/daily?days=" + days)
  const timeOfUse = useReading<TimeOfUse>("/api/energy/time-of-use?days=month")
  const recentTimeOfUse = useReading<TimeOfUse>("/api/energy/time-of-use?days=7")
  const recent = history?.data
  const historyReading = intraday ? intervals : yearly ? months : history
  const usagePoints = intraday ? intervals?.data?.map(({start, end, energyKwh, coverage, inProgress}) => ({
    date: start, energyKwh,
    detail: `${start.replace("T"," ")} → ${end.replace("T"," ")} · ${inProgress ? "进行中 · " : ""}${coverage === 0 ? "缺少采样" : coverage === 1 ? "采样完整" : "部分采样"} · 覆盖率 ${(coverage * 100).toFixed(1)}%`,
  })) : yearly ? months?.data?.map(month => ({date:month.month, energyKwh:month.energyKwh, detail:`有读数 ${month.observedDays} 天`})) : recent?.days
  const tariff = timeOfUse?.data?.total
  const monthlyCoverage = tariff && tariff.coverage < 1
    ? `${(tariff.coverage * 100).toFixed(1)}`
    : null
  const peak = tariff?.peakKwh
  const valley = tariff?.valleyKwh
  const combined = peak != null && valley != null ? peak + valley : 0
  const share = (value: number | null | undefined) =>
    combined > 0 && value != null ? `占比${Math.round(value / combined * 100)}%` : "—"
  const totals = [
    { label: "当月峰段电量", shortLabel: "峰段", value: display(peak), unit: "kWh", badge: share(peak) },
    { label: "当月谷段电量", shortLabel: "谷段", value: display(valley), unit: "kWh", badge: share(valley) },
    { label: "当月电量", shortLabel: "总电量", shortBadge: "读数", value: display(currentMonth?.data?.availableKwh), unit: "kWh", badge: "电表读数" },
    { label: "当月电费", shortLabel: "电费", value: formatUsage(tariff?.totalCost ?? null, "cost"), unit: "元", badge: tariff ? "估算" : "—" },
  ]

  return (
    <main className="mx-auto w-full min-w-0 max-w-7xl space-y-5 px-4 py-8 sm:px-8">
      <h1 className="flex items-center gap-3 border-b pb-5 text-2xl font-semibold tracking-tight">
        <BarChart3 className="size-6 text-muted-foreground" aria-hidden="true" />
        用电统计
      </h1>
      <div className="space-y-2">
        <h2 className="font-semibold">本月</h2>
        <MetricCards cards={totals} singleRow />
        {monthlyCoverage !== null && (
          <p className="text-xs text-muted-foreground">
            当月峰谷采样覆盖率{monthlyCoverage === "100.0" ? "接近 100%" : ` ${monthlyCoverage}%`}，峰谷占比和电费估算基于有效采样。
          </p>
        )}
      </div>
      <RefreshStatus reading={currentMonth}/>
      <RefreshStatus reading={timeOfUse}/>
      <Card className="min-w-0">
        <CardHeader className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid gap-1">
            <CardTitle>历史用电</CardTitle>
            <CardDescription>{days === "1" ? "每 0.5h 用电" : days === "3" ? "每 1h 用电" : yearly ? "按月累计 · 含本月" : "按天累计 · 含今天"}</CardDescription>
          </div>
          <select className="rounded-md border bg-background px-2 py-1 text-sm sm:hidden" aria-label="用电统计范围" value={days} onChange={event => setDays(event.target.value)}>
            <option value="1">近 1 天</option><option value="3">近 3 天</option>
            <option value="30">近 30 天</option><option value="year">近 1 年</option>
          </select>
          <Tabs className="hidden sm:flex" value={days} onValueChange={setDays} aria-label="用电统计范围">
            <TabsList>
              <TabsTrigger value="1">近 1 天</TabsTrigger>
              <TabsTrigger value="3">近 3 天</TabsTrigger>
              <TabsTrigger value="30">近 30 天</TabsTrigger>
              <TabsTrigger value="year">近 1 年</TabsTrigger>
            </TabsList>
          </Tabs>
          <Tabs value={chart} onValueChange={setChart} aria-label="历史用电图表类型">
            <TabsList>
              <TabsTrigger value="line">折线图</TabsTrigger>
              <TabsTrigger value="bar">柱状图</TabsTrigger>
            </TabsList>
          </Tabs>
        </CardHeader>
        <CardContent>
          <RefreshStatus reading={historyReading}/>
          {usagePoints?.some(point => point.energyKwh != null) ? (
            <Suspense fallback={<Empty>正在加载图表</Empty>}>
              <DailyChart days={usagePoints} bar={chart === "bar"} monthly={yearly} intraday={intraday} />
            </Suspense>
          ) : (
            <Empty>
              {historyReading?.error
                ? "用电数据加载失败"
                : historyReading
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
      <PowerDetail history />
      <TimeOfUseCard reading={recentTimeOfUse} metric="energy" />
      <TimeOfUseCard reading={recentTimeOfUse} metric="cost" />
    </main>
  )
}

export type MonthEnergy = {
  month: string
  energyKwh: number | null
  observedDays: number
}

function TimeOfUseCard({
  reading,
  metric,
}: {
  reading: ReturnType<typeof useReading<TimeOfUse>>
  metric: UsageMetric
}) {
  const [chart, setChart] = useChartPreference("time-of-use-" + metric, "bar", "line")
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{metric === "energy" ? "峰谷电量" : "峰谷电费"}</CardTitle>
          <Tabs value={chart} onValueChange={setChart} aria-label={metric === "energy" ? "峰谷电量图表类型" : "峰谷电费图表类型"}>
            <TabsList>
              <TabsTrigger value="line">折线图</TabsTrigger>
              <TabsTrigger value="bar">柱状图</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <CardDescription>近 7 天</CardDescription>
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
              <TimeOfUseChart days={usage.days} metric={metric} bar={chart === "bar"} />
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
