import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts"
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart"
import type { Day, Point } from "./App"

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
