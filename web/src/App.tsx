import { lazy, Suspense, useEffect, useState } from "react"
import { Activity, BatteryCharging, CalendarDays, Gauge, Zap } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"

export type Day = { date: string; energyKwh: number | null; status: DayStatus }
type Latest = { sampledAt: string } & Record<"total" | "power" | "voltage" | "current" | "frequency" | "factor" | "apparent" | "reactive" | "temperature", number | null>
type Summary = { latest: Latest | null; status: "empty" | "current" | "stale"; today: Day; yesterday: Day }
type History = { days: Day[]; counts: Record<Day["status"], number>; availableKwh: number | null; completeKwh: number | null }
export type Point = { time: string; watts: number | null }

type DayStatus = "complete" | "partial" | "in_progress" | "missing"
const number = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 3 })
const display = (value?: number | null) => value == null ? "—" : number.format(value)
const metrics = [
  ["电压", "voltage", "V"], ["电流", "current", "A"], ["频率", "frequency", "Hz"],
  ["功率因数", "factor", ""], ["视在功率", "apparent", "VA"],
  ["无功功率", "reactive", "var"], ["探头温度", "temperature", "°C"],
] as const

function useReading<T>(path: string) {
  const [state, setState] = useState<{ path: string; data?: T; error?: boolean }>()
  useEffect(() => {
    const abort = new AbortController()
    let loading = false
    async function update() {
      if (loading) return
      loading = true
      try {
        const response = await fetch(path, { signal: AbortSignal.any([abort.signal, AbortSignal.timeout(10000)]) })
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

const DailyChart = lazy(() => import("./charts").then(module => ({ default: module.DailyChart })))
const PowerChart = lazy(() => import("./charts").then(module => ({ default: module.PowerChart })))
const MQTTSettings = lazy(() => import("./MQTTSettings"))

export default function App() {
  const [settings, setSettings] = useState(window.location.hash === "#settings")
  useEffect(() => {
    const navigate = () => setSettings(window.location.hash === "#settings")
    window.addEventListener("hashchange", navigate)
    return () => window.removeEventListener("hashchange", navigate)
  }, [])
  return settings
    ? <Suspense fallback={<Empty>正在加载设置</Empty>}><MQTTSettings /></Suspense>
    : <Dashboard />
}

function Dashboard() {
  const [days, setDays] = useState("7")
  const overview = useReading<Summary>("/api/summary")
  const history = useReading<History>("/api/energy/daily?days=" + days)
  const power = useReading<Point[]>("/api/power/today")
  const summary = overview?.data
  const latest = summary?.latest
  const recent = history?.data
  const cards = [
    { label: "今日用电", value: summary?.today.energyKwh, unit: "kWh", icon: Zap },
    { label: "昨日用电", value: summary?.yesterday.energyKwh, unit: "kWh", icon: CalendarDays },
    { label: "电表累计", value: latest?.total, unit: "kWh", icon: BatteryCharging },
    { label: "最新有功功率", value: latest?.power, unit: "W", icon: Gauge },
  ]
  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b pb-5">
        <h1 className="flex items-center gap-3 text-2xl font-semibold tracking-tight"><Activity className="size-6 text-muted-foreground" />电力监控</h1>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
          {latest && <time dateTime={latest.sampledAt}>最后采样 {latest.sampledAt.slice(0, 19).replace("T", " ")}</time>}
          <a href="#settings" className="rounded-md border px-3 py-1 text-foreground hover:bg-muted">设置</a>
          <Badge variant={summary?.status === "current" ? "default" : "outline"}>
            {overview?.error ? "读数加载失败" : summary?.status === "current" ? "采样正常" : summary?.status === "stale" ? "数据未更新" : summary ? "等待数据" : "正在加载"}
          </Badge>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map(({ label, value, unit, icon: Icon }) => (
          <Card key={label}>
            <CardHeader><CardTitle className="flex items-center justify-between gap-2 text-sm">{label}<Icon className="size-4 shrink-0 text-muted-foreground" /></CardTitle></CardHeader>
            <CardContent className="flex flex-wrap items-baseline gap-1.5">
              <strong className="text-xl font-semibold tabular-nums sm:text-2xl">{display(value)}</strong>
              <span className="text-xs text-muted-foreground">{unit}</span>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>每日用电</CardTitle>
              <Tabs value={days} onValueChange={setDays} aria-label="用电统计范围">
                <TabsList><TabsTrigger value="7">近 7 天</TabsTrigger><TabsTrigger value="30">近 30 天</TabsTrigger></TabsList>
              </Tabs>
            </div>
            <CardDescription>可用读数合计 {display(recent?.availableKwh)} kWh · 完整日合计 {display(recent?.completeKwh)} kWh</CardDescription>
          </CardHeader>
          <CardContent>
            {recent?.availableKwh != null ? (
              <Suspense fallback={<Empty>正在加载图表</Empty>}><DailyChart days={recent.days} /></Suspense>
            ) : <Empty>{history?.error ? "用电数据加载失败" : history ? "暂无用电数据" : "正在加载"}</Empty>}
            {recent && <p className="mt-2 text-xs text-muted-foreground">
              完整 {recent.counts.complete} 天 · 部分 {recent.counts.partial} 天 · 进行中 {recent.counts.in_progress} 天 · 缺失 {recent.counts.missing} 天
            </p>}
          </CardContent>
        </Card>
        <Card className="min-w-0">
          <CardHeader><CardTitle>今日功率</CardTitle><CardDescription>有功功率（W） · 电表本地时间</CardDescription></CardHeader>
          <CardContent>
            {power?.data?.length ? (
              <Suspense fallback={<Empty>正在加载图表</Empty>}><PowerChart data={power.data} /></Suspense>
            ) : <Empty>{power?.error ? "功率数据加载失败" : power ? "今日暂无功率采样" : "正在加载"}</Empty>}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>最新读数</CardTitle></CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-7">
            {metrics.map(([label, key, unit]) => (
              <div key={key}>
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="mt-1 font-medium tabular-nums">{display(latest?.[key])} {unit}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
    </main>
  )
}

function Empty({ children }: { children: string }) {
  return <div className="grid h-56 place-items-center rounded-lg border border-dashed text-sm text-muted-foreground">{children}</div>
}
