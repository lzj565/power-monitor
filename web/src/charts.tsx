import { useId } from "react"
import { formatUsage, usageUnits, type UsageMetric } from "./time-of-use-display"
import { Area, AreaChart, Bar, BarChart, CartesianGrid, LabelList, Legend, Rectangle, XAxis, YAxis } from "recharts"
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart"
import type { Day, Point, UsageDay } from "./App"

const dayStatus = { complete: "完整", partial: "部分数据", in_progress: "进行中", missing: "缺失" }

export function DailyChart({ days }: { days: Day[] }) {
  const gradientId = useId()
  return (
    <ChartContainer className="h-56 w-full sm:h-64 [&_.recharts-cartesian-axis-tick_text]:fill-foreground" config={{ energyKwh: { label: "用电量（kWh）", color: "var(--chart-usage-daily)" } }}>
      <AreaChart accessibilityLayer data={days} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--color-energyKwh)" stopOpacity={0.42} />
            <stop offset="100%" stopColor="var(--color-energyKwh)" stopOpacity={0.04} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
        <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={10} tickFormatter={(date: string) => date.slice(5)} minTickGap={16} />
        <YAxis width={40} tickLine={false} axisLine={false} />
        <ChartTooltip filterNull={false} cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "3 4" }} content={<ChartTooltipContent indicator="line" labelFormatter={(date, payload) => {
          const reading = payload[0]?.payload as Day | undefined
          return reading ? date + " · " + dayStatus[reading.status] : date
        }} />} />
        <Area
          type="monotone"
          dataKey="energyKwh"
          stroke="var(--color-energyKwh)"
          strokeWidth={2}
          fill={`url(#${gradientId})`}
          fillOpacity={1}
          dot={{ r: 2, fill: "var(--color-energyKwh)", strokeWidth: 0 }}
          connectNulls={false}
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  )
}

export function PowerChart({ data }: { data: Point[] }) {
  const gradientId = useId()
  const points = data.map((point) => ({
    ...point,
    timestamp: Date.parse(point.time),
    clock: point.time.slice(11, 19),
  }))
  const readings = points.filter((point) => point.watts != null)
  const ticks = readings
    .filter((_, index) => index % Math.max(1, Math.ceil(readings.length / 5)) === 0)
    .map((point) => point.timestamp)

  return (
    <ChartContainer className="h-56 w-full sm:h-64 [&_.recharts-cartesian-axis-tick_text]:fill-foreground" config={{ watts: { label: "功率（W）", color: "var(--chart-usage-daily)" } }}>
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
          tickFormatter={(tick: number) => points.find((point) => point.timestamp === tick)?.clock.slice(0, 5) ?? ""}
        />
        <YAxis width={48} tickLine={false} axisLine={false} />
        <ChartTooltip
          cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "3 4" }}
          content={<ChartTooltipContent indicator="line" labelFormatter={(_, payload) => payload[0]?.payload.clock} />}
        />
        <Area
          type="linear"
          dataKey="watts"
          stroke="var(--color-watts)"
          strokeWidth={2}
          fill={`url(#${gradientId})`}
          fillOpacity={1}
          dot={readings.length < 50 ? { r: 2, fill: "var(--color-watts)", strokeWidth: 0 } : false}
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

export function TimeOfUseChart({ days, metric }: { days: UsageDay[]; metric: UsageMetric }) {
  const unit = usageUnits[metric]
  const data = days.map((day) => {
    const peak = metric === "energy" ? day.peakKwh : day.peakCost
    const valley = metric === "energy" ? day.valleyKwh : day.valleyCost
    const total = metric === "cost"
      ? day.totalCost
      : peak != null && valley != null ? peak + valley : null
    return { date: day.date, coverage: day.coverage, peak, valley, total }
  })
  const labelWidth = Math.max(48, ...data.map(({ total }) => formatUsage(total, metric).length * 8 + 12))

  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={`每日峰谷${metric === "energy" ? "电量" : "电费"}图`}>
      <ChartContainer className="h-56 w-full sm:h-64 [&_.recharts-cartesian-axis-tick_text]:fill-foreground" style={{ minWidth: 64 + days.length * labelWidth }} config={timeOfUseColors}>
        <BarChart accessibilityLayer data={data} margin={{ top: 22, right: 12, bottom: 0, left: 0 }}>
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
          <Bar name="峰段" dataKey="peak" stackId="usage" fill="var(--color-peak)" maxBarSize={54} radius={[0, 0, 4, 4]} isAnimationActive={false} />
          {/* Keep label positions when the upper segment has zero height. */}
          <Bar name="谷段" dataKey="valley" stackId="usage" fill="var(--color-valley)" maxBarSize={54} radius={[4, 4, 0, 0]} isAnimationActive={false} shape={<Rectangle />}>
            <LabelList
              dataKey="total"
              position="top"
              offset={5}
              fill="var(--foreground)"
              fontSize={12}
              fontWeight={600}
              formatter={(value) => value == null ? "" : formatUsage(Number(value), metric)}
            />
          </Bar>
        </BarChart>
      </ChartContainer>
    </div>
  )
}
