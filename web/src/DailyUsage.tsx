import { lazy, Suspense, useState } from "react"
import {
  Card,
  CardTitle,
  CardHeader,
  CardDescription,
  CardContent,
} from "@/components/ui/card"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useReading, useChartPreference, display } from "./readings"
import { Empty } from "./Feedback"
import {
  formatUsage,
  usageUnits,
  type UsageMetric,
} from "./time-of-use-display"
import type { History, TimeOfUse } from "./readings"
import { PowerDetail } from "./PowerDetail"
import { RefreshStatus } from "./RefreshStatus"
import { Metric } from "./Metric"
const DailyChart = lazy(() =>
  import("./charts").then((module) => ({ default: module.DailyChart }))
)
const TimeOfUseChart = lazy(() =>
  import("./charts").then((module) => ({ default: module.TimeOfUseChart }))
)
export default function DailyUsage() {
  const [days, setDays] = useState("1")
  const [chart, setChart] = useChartPreference("history", "line", "bar")
  const yearly = days === "year"
  const intraday = days === "1" || days === "3"
  const intervals = useReading<
    {
      start: string
      end: string
      energyKwh: number | null
      coverage: number
      inProgress: boolean
    }[]
  >(intraday ? "/api/energy/intervals?days=" + days : "")
  const months = useReading<MonthEnergy[]>(yearly ? "/api/energy/months" : "")
  const currentMonth = useReading<History>(
    "/api/energy/daily?days=month",
    120000
  )
  const history = useReading<History>(
    yearly || intraday ? "" : "/api/energy/daily?days=" + days
  )
  const timeOfUse = useReading<TimeOfUse>("/api/energy/time-of-use?days=month")
  const recentTimeOfUse = useReading<TimeOfUse>(
    "/api/energy/time-of-use?days=7"
  )
  const recent = history?.data
  const historyReading = intraday ? intervals : yearly ? months : history
  const usagePoints = intraday
    ? intervals?.data?.map(
        ({ start, end, energyKwh, coverage, inProgress }) => ({
          date: start,
          energyKwh,
          detail: `${start.replace("T", " ")} → ${end.replace("T", " ")} · ${inProgress ? "进行中 · " : ""}${coverage === 0 ? "缺少采样" : coverage === 1 ? "采样完整" : "部分采样"} · 覆盖率 ${(coverage * 100).toFixed(1)}%`,
        })
      )
    : yearly
      ? months?.data?.map((month) => ({
          date: month.month,
          energyKwh: month.energyKwh,
          detail: `有读数 ${month.observedDays} 天`,
        }))
      : recent?.days
  const tariff = timeOfUse?.data?.total
  const monthlyCoverage =
    tariff && tariff.coverage < 1
      ? `${(tariff.coverage * 100).toFixed(1)}`
      : null
  const peak = tariff?.peakKwh
  const valley = tariff?.valleyKwh
  const combined = peak != null && valley != null ? peak + valley : 0
  const share = (value: number | null | undefined) =>
    combined > 0 && value != null
      ? `占比${Math.round((value / combined) * 100)}%`
      : "—"
  const totals = [
    {
      label: "本月总用电",
      loading: !currentMonth,
      value: display(currentMonth?.data?.availableKwh),
      unit: "kWh",
      note: "电表读数",
    },
    {
      label: "本月估算电费",
      loading: !timeOfUse,
      value: formatUsage(tariff?.totalCost ?? null, "cost"),
      unit: "元",
      note: "按第一档单价估算",
    },
    {
      label: "峰段用电",
      loading: !timeOfUse,
      value: display(peak),
      unit: "kWh",
      note: share(peak),
      tone: "peak",
    },
    {
      label: "谷段用电",
      loading: !timeOfUse,
      value: display(valley),
      unit: "kWh",
      note: share(valley),
      tone: "valley",
    },
  ]
  return (
    <main className="workspace">
      <div className="summary-grid">
        {totals.map((item) => (
          <Metric key={item.label} {...item} />
        ))}
      </div>
      {monthlyCoverage !== null && (
        <p className="text-xs text-muted-foreground">
          当月峰谷采样覆盖率
          {monthlyCoverage === "100.0" ? "接近 100%" : ` ${monthlyCoverage}%`}
          ，峰谷占比和电费估算基于有效采样。
        </p>
      )}
      <RefreshStatus reading={currentMonth} />
      <RefreshStatus reading={timeOfUse} />
      <Card className="min-w-0">
        <CardHeader className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid gap-1">
            <CardTitle>历史用电</CardTitle>
            <CardDescription>
              {days === "1"
                ? "每半小时用电"
                : days === "3"
                  ? "每小时用电"
                  : yearly
                    ? "按月累计 · 含本月"
                    : "按天累计 · 含今天"}
            </CardDescription>
          </div>
          <select
            className="rounded-md border bg-background px-2 py-1 text-sm sm:hidden"
            aria-label="用电统计范围"
            value={days}
            onChange={(event) => setDays(event.target.value)}
          >
            <option value="1">近 1 天</option>
            <option value="3">近 3 天</option>
            <option value="30">近 30 天</option>
            <option value="year">近 1 年</option>
          </select>
          <Tabs
            className="hidden sm:flex"
            value={days}
            onValueChange={setDays}
            aria-label="用电统计范围"
          >
            <TabsList>
              <TabsTrigger value="1">近 1 天</TabsTrigger>
              <TabsTrigger value="3">近 3 天</TabsTrigger>
              <TabsTrigger value="30">近 30 天</TabsTrigger>
              <TabsTrigger value="year">近 1 年</TabsTrigger>
            </TabsList>
          </Tabs>
          <Tabs
            value={chart}
            onValueChange={setChart}
            aria-label="历史用电图表类型"
          >
            <TabsList>
              <TabsTrigger value="line">折线图</TabsTrigger>
              <TabsTrigger value="bar">柱状图</TabsTrigger>
            </TabsList>
          </Tabs>
        </CardHeader>
        <CardContent>
          <RefreshStatus reading={historyReading} />
          {usagePoints?.some((point) => point.energyKwh != null) ? (
            <Suspense fallback={<Empty>正在加载图表</Empty>}>
              <DailyChart
                days={usagePoints}
                bar={chart === "bar"}
                monthly={yearly}
                intraday={intraday}
              />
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
      <RefreshStatus reading={recentTimeOfUse} />
      <div className="tariff-grid">
        <TimeOfUseCard reading={recentTimeOfUse} metric="energy" />
        <TimeOfUseCard reading={recentTimeOfUse} metric="cost" />
      </div>
      <PowerDetail history />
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
  const [chart, setChart] = useChartPreference(
    "time-of-use-" + metric,
    "bar",
    "line"
  )
  const usage = reading?.data
  const total = usage?.total
  const hasData =
    total != null && total.peakKwh != null && total.valleyKwh != null
  const peak = (metric === "energy" ? total?.peakKwh : total?.peakCost) ?? null
  const valley =
    (metric === "energy" ? total?.valleyKwh : total?.valleyCost) ?? null
  const combined =
    metric === "cost"
      ? (total?.totalCost ?? null)
      : peak != null && valley != null
        ? peak + valley
        : null
  const unit = usageUnits[metric]

  return (
    <Card className="min-w-0">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{metric === "energy" ? "峰谷电量" : "峰谷电费"}</CardTitle>
          <Tabs
            value={chart}
            onValueChange={setChart}
            aria-label={
              metric === "energy" ? "峰谷电量图表类型" : "峰谷电费图表类型"
            }
          >
            <TabsList>
              <TabsTrigger value="line">折线图</TabsTrigger>
              <TabsTrigger value="bar">柱状图</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <CardDescription>近 7 天</CardDescription>
        {hasData && (
          <CardDescription>
            峰段 {formatUsage(peak, metric)} {unit} · 谷段{" "}
            {formatUsage(valley, metric)} {unit}
            {" · 合计 "}
            {formatUsage(combined, metric)} {unit}
          </CardDescription>
        )}
        {usage && metric === "cost" && (
          <CardDescription>
            按当前第一档单价估算 · 峰段 {usage.peakStart}–{usage.peakEnd}，
            {usage.peakPrice} 元/kWh · 谷段 {usage.valleyPrice} 元/kWh
          </CardDescription>
        )}
      </CardHeader>
      <CardContent>
        {usage && hasData ? (
          <>
            <Suspense fallback={<Empty>正在加载图表</Empty>}>
              <TimeOfUseChart
                days={usage.days}
                metric={metric}
                bar={chart === "bar"}
              />
            </Suspense>
            <p className="mt-2 text-xs text-muted-foreground">
              数据覆盖率 {(usage.total.coverage * 100).toFixed(1)}%
              {usage.total.coverage < 1 && " · 仅统计有效采样区间"}
            </p>
          </>
        ) : (
          <Empty>
            {reading?.error
              ? "峰谷统计加载失败"
              : usage
                ? "暂无有效峰谷采样"
                : "正在加载"}
          </Empty>
        )}
      </CardContent>
    </Card>
  )
}
