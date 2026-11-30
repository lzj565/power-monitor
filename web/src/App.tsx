import type { HourlyDay } from "./HourlyHeatmap"
import { formatUsage, usageUnits, type UsageMetric } from "./time-of-use-display"
import type { FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { lazy, Suspense, useEffect, useRef, useState } from "react"
import {
  Activity,
  BatteryCharging,
  CalendarDays,
  Gauge,
  Zap,
  BarChart3,
  Menu,
  Settings,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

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
  { id: "#settings", label: "设置", icon: Settings },
]

export default function App() {
  const [hash, setHash] = useState(window.location.hash)
  const [adminToken, setAdminToken] = useState("")
  const drawer = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const navigate = () => setHash(window.location.hash)
    window.addEventListener("hashchange", navigate)
    return () => window.removeEventListener("hashchange", navigate)
  }, [])
  const page = pages.find((item) => item.id === hash)?.id ?? "#monitor"
  const navigation = (
    <nav aria-label="主导航" className="grid gap-1">
      {pages.map(({ id, label, icon: Icon }) => (
        <a
          key={id}
          href={id}
          aria-current={page === id ? "page" : undefined}
          onClick={() => drawer.current?.close()}
          className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-muted aria-[current=page]:bg-muted aria-[current=page]:font-semibold"
        >
          <Icon className="size-4" aria-hidden="true" />
          {label}
        </a>
      ))}
    </nav>
  )
  return (
    <div className="min-h-screen md:grid md:grid-cols-[13rem_minmax(0,1fr)]">
      <aside className="hidden border-r bg-sidebar p-4 md:block">
        <div className="mb-5 flex items-center gap-2 px-3 text-sm font-semibold">
          <Zap className="size-4" />
          电力监控
        </div>
        {navigation}
      </aside>
      <div className="min-w-0">
        <header className="flex items-center gap-3 border-b px-4 py-3 md:hidden">
          <button
            type="button"
            aria-label="打开导航"
            className="rounded-md border p-2"
            onClick={() => drawer.current?.showModal()}
          >
            <Menu className="size-4" />
          </button>
          <span className="text-sm font-semibold">电力监控</span>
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
        ) : page === "#settings" ? (
          <SettingsPage token={adminToken} unlock={setAdminToken} />
        ) : (
          <Dashboard />
        )}
      </div>
    </div>
  )
}

function SettingsPage({
  token,
  unlock,
}: {
  token: string
  unlock: (value: string) => void
}) {
  const [draft, setDraft] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError("")
    setBusy(true)
    try {
      const response = await fetch("/api/settings/mqtt", {
        headers: { Authorization: "Bearer " + draft },
        signal: AbortSignal.timeout(10000),
      })
      if (response.status === 401) throw Error("管理员令牌无效")
      if (response.status === 503)
        throw Error("启动服务时需要传入 POWER_ADMIN_TOKEN")
      if (!response.ok)
        throw Error("无法打开设置（HTTP " + response.status + "）")
      unlock(draft)
      setDraft("")
    } catch (error) {
      setError(error instanceof Error ? error.message : "无法打开设置")
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto max-w-5xl space-y-5 px-4 py-8 sm:px-8">
      <h1 className="text-2xl font-semibold">设置</h1>
      {!token ? (
        <Card>
          <CardContent>
            <form onSubmit={submit} className="grid max-w-sm gap-3">
              <label className="grid gap-2 text-sm">
                管理员令牌
                <input
                  className="rounded-md border bg-background px-3 py-2"
                  required
                  type="password"
                  autoComplete="current-password"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                />
              </label>
              <Button
                type="submit"
                disabled={busy}
                className="justify-self-start"
              >
                {busy ? "正在验证" : "打开设置"}
              </Button>
              {error && (
                <p role="alert" className="text-sm">
                  {error}
                </p>
              )}
            </form>
          </CardContent>
        </Card>
      ) : (
        <Tabs defaultValue="mqtt">
          <TabsList aria-label="设置类别">
            <TabsTrigger value="mqtt">MQTT 配置</TabsTrigger>
            <TabsTrigger value="tariff">峰谷电配置</TabsTrigger>
          </TabsList>
          <TabsContent value="mqtt">
            <Suspense fallback={<Empty>正在加载设置</Empty>}>
              <MQTTSettings token={token} />
            </Suspense>
          </TabsContent>
          <TabsContent value="tariff">
            <Suspense fallback={<Empty>正在加载设置</Empty>}>
              <TariffSettings token={token} />
            </Suspense>
          </TabsContent>
        </Tabs>
      )}
    </main>
  )
}

function Dashboard() {
  const overview = useReading<Summary>("/api/summary")
  const power = useReading<Point[]>("/api/power/today")
  const hourly = useReading<HourlyDay[]>("/api/energy/hourly")
  const summary = overview?.data
  const latest = summary?.latest
  const cards = [
    {
      label: "今日用电",
      value: summary?.today.energyKwh,
      unit: "kWh",
      icon: Zap,
    },
    {
      label: "昨日用电",
      value: summary?.yesterday.energyKwh,
      unit: "kWh",
      icon: CalendarDays,
    },
    {
      label: "电表累计",
      value: latest?.total,
      unit: "kWh",
      icon: BatteryCharging,
    },
    { label: "最新有功功率", value: latest?.power, unit: "W", icon: Gauge },
  ]
  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-8">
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

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map(({ label, value, unit, icon: Icon }) => (
          <Card key={label}>
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-2 text-sm">
                {label}
                <Icon className="size-4 shrink-0 text-muted-foreground" />
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap items-baseline gap-1.5">
              <strong className="text-xl font-semibold tabular-nums sm:text-2xl">
                {display(value)}
              </strong>
              <span className="text-xs text-muted-foreground">{unit}</span>
            </CardContent>
          </Card>
        ))}
      </div>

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
  const recent = history?.data
  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-8 sm:px-8">
      <h1 className="text-2xl font-semibold">用电统计</h1>
      <Card className="min-w-0">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>每日用电</CardTitle>
            <Tabs
              value={days}
              onValueChange={setDays}
              aria-label="用电统计范围"
            >
              <TabsList>
                <TabsTrigger value="7">近 7 天</TabsTrigger>
                <TabsTrigger value="30">近 30 天</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
          <CardDescription>
            可用读数合计 {display(recent?.availableKwh)} kWh · 完整日合计{" "}
            {display(recent?.completeKwh)} kWh
          </CardDescription>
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
      <TimeOfUseCards days={days} />
    </main>
  )
}

function TimeOfUseCards({ days }: { days: string }) {
  const reading = useReading<TimeOfUse>("/api/energy/time-of-use?days=" + days)
  return (
    <>
      <TimeOfUseCard reading={reading} metric="energy" />
      <TimeOfUseCard reading={reading} metric="cost" />
    </>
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
