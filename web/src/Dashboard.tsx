import { lazy, Suspense } from "react"
import { Activity, ChevronDown, RadioTower } from "lucide-react"
import type { HourlyDay } from "./HourlyHeatmap"
import {
  Card,
  CardContent,
  CardTitle,
  CardHeader,
  CardDescription,
} from "@/components/ui/card"
import { buttonVariants } from "@/components/ui/button"
import { PowerDetail } from "./PowerDetail"
import { Metric } from "./Metric"
import { Empty, Skeleton, Alert } from "./Feedback"
import { RefreshStatus } from "./RefreshStatus"
import { display, useReading, type Summary, type Latest } from "./readings"
const metrics = [
  ["电压", "voltage", "V"],
  ["电流", "current", "A"],
  ["频率", "frequency", "Hz"],
  ["功率因数", "factor", ""],
  ["视在功率", "apparent", "VA"],
  ["无功功率", "reactive", "var"],
  ["探头温度", "temperature", "°C"],
] as const

const HourlyHeatmap = lazy(() => import("./HourlyHeatmap"))
function Connection() {
  const reading = useReading<{
    status: "unconfigured" | "connecting" | "subscribed" | "retrying"
  }>("/api/settings/mqtt")
  const status = reading?.data?.status
  if (reading?.error) return <RefreshStatus reading={reading} />
  if (!status) return <Skeleton />
  const message = {
    unconfigured: "连接电表后，即可查看实时功率和用电趋势。",
    connecting: "正在连接 MQTT 服务器…",
    subscribed: "已订阅设备主题，等待电表首次上报。",
    retrying: "连接或订阅失败，正在重试。请检查服务器地址与连接凭据。",
  }[status]
  return (
    <Card className="items-center px-5 py-10 text-center">
      <RadioTower className="size-8 text-primary" />
      <CardTitle>
        {status === "unconfigured" ? "配置 MQTT 连接" : "等待电表数据"}
      </CardTitle>
      <CardDescription>{message}</CardDescription>
      <a className={buttonVariants()} href="#settings/mqtt">
        {status === "unconfigured" ? "前往配置" : "查看 MQTT 设置"}
      </a>
    </Card>
  )
}

function Parameters({ latest }: { latest: Latest }) {
  const rows = metrics.map(([label, key, unit]) => (
    <div key={key}>
      <dt>{label}</dt>
      <dd>
        {display(latest[key])} <span>{unit}</span>
      </dd>
    </div>
  ))
  return (
    <>
      <Card className="hidden md:flex">
        <CardHeader>
          <CardTitle>电表参数</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="parameters">{rows}</dl>
        </CardContent>
      </Card>
      <details className="order-last rounded-xl border bg-card px-4 text-sm md:hidden">
        <summary className="flex min-h-12 cursor-pointer items-center justify-between font-medium">
          更多电表参数
          <ChevronDown size={16} />
        </summary>
        <dl className="parameters">{rows.slice(3)}</dl>
      </details>
    </>
  )
}

export default function Dashboard() {
  const overview = useReading<Summary>("/api/summary")
  const summary = overview?.data
  const latest = summary?.latest
  const hourly = useReading<HourlyDay[]>(latest ? "/api/energy/hourly" : "")
  const stale = summary?.status === "stale" || overview?.error
  const statuses = {
    complete: "完整",
    partial: "部分数据",
    in_progress: "进行中",
    missing: "缺失",
  }
  if (!summary || !latest)
    return (
      <main className="workspace">
        <RefreshStatus reading={overview} />
        {summary ? (
          <Connection />
        ) : !overview ? (
          <>
            <Skeleton />
            <Skeleton />
          </>
        ) : null}
      </main>
    )
  const period = summary.tariffPeriod
  return (
    <main className="workspace">
      <RefreshStatus reading={overview} />
      {summary.status === "stale" && (
        <Alert>电表数据未更新，以下为最后一次采样读数。</Alert>
      )}
      <div className="summary-grid monitor">
        <Card className="power-metric" data-stale={Boolean(stale)}>
          <div className="flex flex-wrap items-center justify-between gap-1">
            <div className="flex items-center gap-1.5 font-medium">
              <Activity size={16} />
              当前有功功率
            </div>
            <span role="status" className="sample-status">
              {overview.error ? "刷新失败" : stale ? "数据过期" : "采样正常"}
            </span>
          </div>
          <div className="power-value">
            <strong>{display(latest.power)}</strong> W
          </div>
          <div className="flex flex-wrap gap-x-4 tabular-nums md:hidden">
            {metrics.slice(0, 3).map(([label, key, unit]) => (
              <span key={key} aria-label={label}>
                {display(latest[key])} {unit}
              </span>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="metric-label" data-tone={period}>
              {period === "peak"
                ? "峰段"
                : period === "valley"
                  ? "谷段"
                  : "时段未知"}
            </span>
            <time dateTime={latest.sampledAt}>
              采样{" "}
              {latest.sampledAt.slice(stale ? 5 : 11, 19).replace("T", " ")}
            </time>
          </div>
        </Card>
        <Metric
          label="今日用电"
          unit="kWh"
          value={display(summary.today.energyKwh)}
          note={statuses[summary.today.status]}
        />
        <Metric
          label="昨日用电"
          unit="kWh"
          value={display(summary.yesterday.energyKwh)}
          note={statuses[summary.yesterday.status]}
        />
        <Metric label="电表累计" unit="kWh" value={display(latest.total)} />
      </div>
      <div className="monitor-grid">
        <PowerDetail />
        <Parameters latest={latest} />
        <Card className="col-span-full">
          <CardHeader>
            <CardTitle>近 7 天用电热力图</CardTitle>
            <CardDescription>
              每小时用电量（kWh） · 应用本地时间
            </CardDescription>
          </CardHeader>
          <CardContent>
            <RefreshStatus reading={hourly} />
            {hourly?.data?.some((day) =>
              day.hours.some((hour) => hour.status === "available")
            ) ? (
              <Suspense fallback={<Skeleton />}>
                <HourlyHeatmap days={hourly.data} />
              </Suspense>
            ) : (
              !hourly?.error && (
                <Empty>{hourly ? "近 7 天暂无小时用电数据" : "正在加载"}</Empty>
              )
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  )
}
