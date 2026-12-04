import { useId } from "react"
import { formatUsage, usageUnits, type UsageMetric } from "./time-of-use-display"
import { Area, AreaChart, Bar, BarChart, CartesianGrid, LabelList, Legend, Line, LineChart, Rectangle, XAxis, YAxis } from "recharts"
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart"
import type { Day, Point, UsageDay } from "./App"

const dayStatus = { complete: "完整", partial: "部分数据", in_progress: "进行中", missing: "缺失" }

type UsagePoint = Day | { date: string; energyKwh: number | null; detail: string }

export function DailyChart({ days, bar, monthly, intraday }: { days: UsagePoint[]; bar: boolean; monthly: boolean; intraday: boolean }) {
  const gradientId = useId()
  const Chart = bar ? BarChart : AreaChart
  return (
    <ChartContainer className="h-56 w-full sm:h-64" config={{ energyKwh: { label: "用电量（kWh）", color: "var(--chart-usage-daily)" } }}>
      <Chart accessibilityLayer data={days} margin={{ top: 12, right: 14 }}>
        <defs><linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="5%" stopColor="var(--color-energyKwh)" stopOpacity={0.35} />
          <stop offset="95%" stopColor="var(--color-energyKwh)" stopOpacity={0.03} />
        </linearGradient></defs>
        <CartesianGrid vertical={false} strokeDasharray="3 4" />
        <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={10} minTickGap={16}
          tickFormatter={(date: string) => intraday ? date.slice(5,16).replace("T"," ") : monthly ? date : date.slice(5)} />
        <YAxis width={48} tickLine={false} axisLine={false} />
        <ChartTooltip filterNull={false} content={<ChartTooltipContent indicator="line" labelFormatter={(date, payload) => {
          const point = payload[0]?.payload as UsagePoint | undefined
          return [intraday && point ? "" : date, point && ("detail" in point ? point.detail : dayStatus[point.status])].filter(Boolean).join(" · ")
        }} />} />
        {bar
          ? <Bar dataKey="energyKwh" fill="var(--color-energyKwh)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
          : <Area dataKey="energyKwh" stroke="var(--color-energyKwh)" strokeWidth={2} type="natural" fill={`url(#${gradientId})`} dot={days.filter(day => day.energyKwh != null).length === 1 ? { r: 3 } : false} activeDot={{ r: 4 }} connectNulls={false} isAnimationActive={false} />}
      </Chart>
    </ChartContainer>
  )
}

function quarterHourKey(time: string) {
  const quarter = Math.floor(Number(time.slice(14, 16)) / 15)
  return time.slice(0, 13) + ":" + quarter + time.slice(19)
}

function peakPowerByQuarterHour(data: Point[]): Point[] {
  const peaks: Point[] = []
  let bucket = ""
  for (const point of data) {
    if (point.watts == null) {
      peaks.push(point)
      bucket = ""
      continue
    }

    const nextBucket = quarterHourKey(point.time)
    if (nextBucket !== bucket) {
      peaks.push(point)
      bucket = nextBucket
    } else if (point.watts > peaks[peaks.length - 1].watts!) {
      peaks[peaks.length - 1] = point
    }
  }
  return peaks
}

function averagePowerByQuarterHour(data: Point[]): Point[] {
  const averages: Point[] = []
  let bucket = ""
  let count = 0
  let sum = 0
  let firstTime = ""

  const flush = () => {
    if (count > 0) averages.push({ time: firstTime, watts: sum / count })
    count = 0
    sum = 0
  }

  for (const point of data) {
    if (point.watts == null) {
      flush()
      averages.push(point)
      continue
    }

    const nextBucket = quarterHourKey(point.time)
    if (nextBucket !== bucket) flush()
    if (count === 0) firstTime = point.time
    bucket = nextBucket
    count++
    sum += point.watts
  }

  flush()
  return averages
}

export function PowerChart({ data, multiDay, hourlyPeak, quarterHourAverage, smooth, maxTicks }: { data: Point[]; multiDay: boolean; hourlyPeak: boolean; quarterHourAverage: boolean; smooth: boolean; maxTicks: number }) {
  const gradientId = useId()
  const chartData = smooth ? peakPowerByQuarterHour(data) : quarterHourAverage ? averagePowerByQuarterHour(data) : data
  const points = chartData.map((point) => ({
    ...point,
    timestamp: Date.parse(point.time),
    clock: point.time.slice(0, 19).replace("T", " "),
  }))
  const readings = points.filter((point) => point.watts != null)
  const ticks = readings
    .filter((_, index) => index % Math.max(1, Math.ceil(readings.length / maxTicks)) === 0)
    .map((point) => point.timestamp)

  return (
    <ChartContainer className="h-56 w-full sm:h-64 [&_.recharts-cartesian-axis-tick_text]:fill-foreground" config={{ watts: { label: smooth ? "15 分钟最高功率（W）" : quarterHourAverage ? "15 分钟平均功率（W）" : hourlyPeak ? "每 1h 最高功率（W）" : "功率（W）", color: "var(--chart-usage-daily)" } }}>
      <AreaChart accessibilityLayer data={points} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--color-watts)" stopOpacity={0.42} />
            <stop offset="100%" stopColor="var(--color-watts)" stopOpacity={0.04} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
        <XAxis
          dataKey="timestamp"
          type="number"
          domain={["dataMin", "dataMax"]}
          ticks={ticks}
          tickLine={false}
          axisLine={false}
          tickMargin={10}
          tickFormatter={(tick: number, index: number) => {
            const clock = points.find(point => point.timestamp === tick)?.clock
            if (!clock) return ""
            if (multiDay) return clock.slice(5, 10)
            const previous = points.find(point => point.timestamp === ticks[index - 1])?.clock
            return previous && previous.slice(0, 10) !== clock.slice(0, 10)
              ? clock.slice(5, 16)
              : clock.slice(11, 16)
          }}
        />
        <YAxis width={48} tickLine={false} axisLine={false} />
        <ChartTooltip
          cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "3 4" }}
          content={<ChartTooltipContent indicator="line" labelFormatter={(_, payload) => payload[0]?.payload.clock} />}
        />
        <Area
          type={smooth ? "natural" : quarterHourAverage ? "monotone" : "linear"}
          dataKey="watts"
          stroke="var(--color-watts)"
          strokeWidth={2}
          fill={`url(#${gradientId})`}
          fillOpacity={1}
          dot={quarterHourAverage || smooth ? ({ cx, cy, index }) => {
            if (cx == null || cy == null || points[index]?.watts == null ||
                points[index - 1]?.watts != null || points[index + 1]?.watts != null) return null
            return <circle key={points[index].timestamp} cx={cx} cy={cy} r={2} fill="var(--color-watts)" />
          } : readings.length < 50 ? { r: 2, fill: "var(--color-watts)", strokeWidth: 0 } : false}
          connectNulls={false}
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  )
}

const timeOfUseColors = {
  peak: { label: "峰段", color: "var(--chart-usage-peak)" },
  valley: { label: "谷段", color: "var(--chart-usage-valley)" },
}

export function TimeOfUseChart({ days, metric, bar }: { days: UsageDay[]; metric: UsageMetric; bar: boolean }) {
  const unit = usageUnits[metric]
  const data = days.map((day) => {
    const peak = metric === "energy" ? day.peakKwh : day.peakCost
    const valley = metric === "energy" ? day.valleyKwh : day.valleyCost
    const total = metric === "cost"
      ? day.totalCost
      : peak != null && valley != null ? peak + valley : null
    return { date: day.date, coverage: day.coverage, peak, valley, total }
  })
  const Chart = bar ? BarChart : LineChart

  return (
    <div className="min-w-0" role="region" aria-label={`每日峰谷${metric === "energy" ? "电量" : "电费"}图`}>
      <ChartContainer className="h-56 w-full sm:h-64 [&_.recharts-cartesian-axis-tick_text]:fill-foreground" config={timeOfUseColors}>
        <Chart accessibilityLayer data={data} margin={{ top: 22, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
          <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={10} tickFormatter={(date: string) => date.slice(5)} minTickGap={10} />
          <YAxis width="auto" tickLine={false} axisLine={false} tickFormatter={(value) => `${value}${unit}`} />
          <Legend />
          <ChartTooltip cursor={false} filterNull={false} content={<ChartTooltipContent
            labelFormatter={(date, payload) => {
              const day = payload[0]?.payload as (typeof data)[number] | undefined
              return day ? `${date} · 覆盖率 ${(day.coverage * 100).toFixed(1)}%` : date
            }}
            formatter={(value, name) => (
              <div className="flex min-w-32 items-stretch gap-2">
                <span className="w-1 rounded-sm" style={{ backgroundColor: name === "峰段" ? "var(--color-peak)" : "var(--color-valley)" }} />
                <span className="text-muted-foreground">{name}</span>
                <span className="ml-auto font-mono tabular-nums">{formatUsage(value == null ? null : Number(value), metric)} {unit}</span>
              </div>
            )}
          />} />
          {bar ? <>
            <Bar name="峰段" dataKey="peak" stackId="usage" fill="var(--color-peak)" maxBarSize={54} radius={[0, 0, 4, 4]} isAnimationActive={false} />
            {/* Keep label positions when the upper segment has zero height. */}
            <Bar name="谷段" dataKey="valley" stackId="usage" fill="var(--color-valley)" maxBarSize={54} radius={[4, 4, 0, 0]} isAnimationActive={false} shape={<Rectangle />}>
              <LabelList
                className="hidden sm:block"
                dataKey="total"
                position="top"
                offset={5}
                fill="var(--foreground)"
                fontSize={12}
                fontWeight={600}
                formatter={(value) => value == null ? "" : formatUsage(Number(value), metric)}
              />
            </Bar>
          </> : <>
            <Line type="monotone" name="峰段" dataKey="peak" stroke="var(--color-peak)" strokeWidth={2} dot={{ r: 2 }} connectNulls={false} isAnimationActive={false} />
            <Line type="monotone" name="谷段" dataKey="valley" stroke="var(--color-valley)" strokeWidth={2} dot={{ r: 2 }} connectNulls={false} isAnimationActive={false} />
          </>}
        </Chart>
      </ChartContainer>
    </div>
  )
}
