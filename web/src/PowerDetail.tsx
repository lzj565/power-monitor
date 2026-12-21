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
import type { Point } from "./readings"
import { averagePowerByQuarterHour, peakPowerByQuarterHour } from "./power"
import { RefreshStatus } from "./RefreshStatus"
const PowerChart = lazy(() =>
  import("./charts").then((module) => ({ default: module.PowerChart }))
)
export function PowerDetail({ history = false }: { history?: boolean }) {
  const [range, setRange] = useState("1")
  const [liveRange, setLiveRange] = useState("6h")
  const multiDay = history && range !== "1"
  const quarterHourAverage = history && range === "1"
  const [curve, setCurve] = useChartPreference(
    "today-power",
    "natural",
    "linear"
  )
  const quarterHourPeak = !history && curve === "natural"
  const reading = useReading<Point[]>(
    "/api/power/history?range=" + (history ? range : liveRange)
  )
  const raw = reading?.data ?? []
  const points = quarterHourPeak
    ? peakPowerByQuarterHour(raw)
    : quarterHourAverage
      ? averagePowerByQuarterHour(raw)
      : raw
  const label = multiDay
    ? "每小时最高功率"
    : quarterHourAverage
      ? "15 分钟平均功率"
      : quarterHourPeak
        ? "15 分钟最高功率"
        : "原始采样"
  const maximum = points.reduce<Point | undefined>(
    (max, point) =>
      point.watts != null && (!max || point.watts > max.watts!) ? point : max,
    undefined
  )
  return (
    <Card className="power-chart min-w-0">
      <CardHeader className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle>{history ? "功率历史" : "功率趋势"}</CardTitle>
          <CardDescription>
            <span className="sr-only">电表本地时间 · </span>
            {label}
            {maximum &&
              ` · ${quarterHourAverage ? "最高均值" : "最高"} ${display(maximum.watts)} W（${maximum.time.slice(5, history ? 19 : 16).replace("T", " ")}）`}
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 max-sm:w-full">
          {!history && (
            <Tabs value={curve} onValueChange={setCurve}>
              <TabsList aria-label="功率统计口径">
                <TabsTrigger value="linear">原始采样</TabsTrigger>
                <TabsTrigger value="natural">15 分钟最高功率</TabsTrigger>
              </TabsList>
            </Tabs>
          )}
          <select
            className="rounded-md border bg-background px-2 py-1 text-sm sm:hidden"
            aria-label={history ? "功率历史范围" : "功率趋势范围"}
            value={history ? range : liveRange}
            onChange={(event) =>
              (history ? setRange : setLiveRange)(event.target.value)
            }
          >
            {(history ? ["1", "3", "7", "30"] : ["6h", "12h", "24h"]).map(
              (value) => (
                <option key={value} value={value}>
                  近 {value}
                  {history ? " 天" : ""}
                </option>
              )
            )}
          </select>
          {!history && (
            <Tabs
              className="hidden sm:flex"
              value={liveRange}
              onValueChange={setLiveRange}
              aria-label="功率趋势范围"
            >
              <TabsList>
                <TabsTrigger value="6h">近 6h</TabsTrigger>
                <TabsTrigger value="12h">近 12h</TabsTrigger>
                <TabsTrigger value="24h">近 24h</TabsTrigger>
              </TabsList>
            </Tabs>
          )}
          {history && (
            <Tabs
              className="hidden sm:flex"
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
        </div>
      </CardHeader>
      <CardContent>
        <RefreshStatus reading={reading} />
        {points.some((point) => point.watts != null) ? (
          <Suspense fallback={<Empty>正在加载图表</Empty>}>
            <PowerChart
              data={points}
              multiDay={multiDay}
              label={label}
              aggregated={quarterHourAverage || quarterHourPeak}
              maxTicks={history ? 5 : 4}
            />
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
