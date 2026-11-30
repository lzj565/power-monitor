import { formatUsage, usageUnits, type UsageMetric } from "./time-of-use-display"
import { Bar, BarChart, CartesianGrid, LabelList, Legend, Line, LineChart, Rectangle, XAxis, YAxis } from "recharts"
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart"
import type { Day, Point, UsageDay } from "./App"

const dayStatus = { complete: "完整", partial: "部分数据", in_progress: "进行中", missing: "缺失" }

export function DailyChart({days}: {days: Day[]}) {
 return (
              <ChartContainer className="h-56 w-full" config={{ energyKwh: { label: "用电量（kWh）", color: "var(--chart-1)" } }}>
                <BarChart accessibilityLayer data={days}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="date" tickFormatter={(date: string) => date.slice(5)} minTickGap={20} />
                  <YAxis width={40} />
                  <ChartTooltip content={<ChartTooltipContent labelFormatter={(date, payload) => {
                    const reading = payload[0]?.payload as Day | undefined
                    return reading ? date + " · " + dayStatus[reading.status] : date
                  }} />} />
                  <Bar dataKey="energyKwh" fill="var(--color-energyKwh)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ChartContainer>
 )
}

export function PowerChart({data}: {data: Point[]}) {
  const points = data.map((point) => ({ ...point, timestamp: Date.parse(point.time), clock: point.time.slice(11, 19) }))
 return (
              <ChartContainer className="h-56 w-full" config={{ watts: { label: "功率（W）", color: "var(--chart-2)" } }}>
                <LineChart accessibilityLayer data={points}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="timestamp" type="number" domain={["dataMin", "dataMax"]} ticks={points.filter((point) => point.watts != null).filter((_, i, all) => i % Math.max(1, Math.ceil(all.length / 5)) === 0).map((point) => point.timestamp)} tickFormatter={(tick: number) => points.find((point) => point.timestamp === tick)?.clock.slice(0, 5) ?? ""} />
                  <YAxis width={40} />
                  <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, payload) => payload[0]?.payload.clock} />} />
                  <Line type="linear" dataKey="watts" stroke="var(--color-watts)" strokeWidth={2} dot={points.length < 50} connectNulls={false} />
                </LineChart>
              </ChartContainer>
 )
}

const timeOfUseColors = {
  peak: { label: "峰段", color: "var(--chart-1)" },
  valley: { label: "谷段", color: "var(--chart-2)" },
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
      <ChartContainer className="h-56 w-full" style={{ minWidth: 64 + days.length * labelWidth }} config={timeOfUseColors}>
        <BarChart accessibilityLayer data={data} margin={{ top: 22, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="date" tickFormatter={(date: string) => date.slice(5)} minTickGap={10} />
          <YAxis width={52} unit={` ${unit}`} />
          <Legend />
          <ChartTooltip filterNull={false} content={<ChartTooltipContent
            labelFormatter={(date, payload) => {
              const day = payload[0]?.payload as (typeof data)[number] | undefined
              return day ? `${date} · 覆盖率 ${(day.coverage * 100).toFixed(1)}%` : date
            }}
            formatter={(value, key) => (
              <span>{key === "peak" ? "峰段" : "谷段"} {formatUsage(value == null ? null : Number(value), metric)} {unit}</span>
            )}
          />} />
          <Bar name="峰段" dataKey="peak" stackId="usage" fill="var(--color-peak)" isAnimationActive={false} />
          {/* Keep label positions when the upper segment has zero height. */}
          <Bar name="谷段" dataKey="valley" stackId="usage" fill="var(--color-valley)" isAnimationActive={false} shape={<Rectangle />}>
            <LabelList
              dataKey="total"
              position="top"
              offset={5}
              fill="currentColor"
              fontSize={11}
              formatter={(value) => value == null ? "" : formatUsage(Number(value), metric)}
            />
          </Bar>
        </BarChart>
      </ChartContainer>
    </div>
  )
}
