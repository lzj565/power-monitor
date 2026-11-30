import { useState } from "react"

type HourReading = {
  hour: number
  energyKwh: number | null
  coverage: number | null
  status: "available" | "missing" | "future"
}

export type HourlyDay = { date: string; hours: HourReading[] }

const hourLabel = (hour: number) => String(hour).padStart(2, "0")
const energyFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 3 })

function describeHour(date: string, reading: HourReading) {
  const time = `${date} ${hourLabel(reading.hour)}:00`
  if (reading.status === "future") return `${time} · 尚未到达`
  if (reading.energyKwh == null || reading.coverage == null) return `${time} · 缺少采样`
  return `${time} · ${energyFormat.format(reading.energyKwh)} kWh · 覆盖率 ${(reading.coverage * 100).toFixed(1)}%`
}

export default function HourlyHeatmap({ days }: { days: HourlyDay[] }) {
  const [active, setActive] = useState<{ date: string; hour: number }>()
  const activeHour = days.find((day) => day.date === active?.date)?.hours.find((reading) => reading.hour === active?.hour)
  const maximum = Math.max(0, ...days.flatMap((day) => day.hours.map((hour) => hour.energyKwh ?? 0)))
  return (
    <>
      <div className="overflow-x-auto pb-2" role="region" aria-label="近 7 天每小时用电热力图">
        <table className="w-full min-w-[42rem] table-fixed border-separate border-spacing-1 text-xs">
          <thead>
            <tr>
              <th className="w-12 text-left" scope="col">日期</th>
              {Array.from({ length: 24 }, (_, hour) => (
                <th key={hour} scope="col" className="font-normal text-muted-foreground">{hourLabel(hour)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {days.map((day) => (
              <tr key={day.date}>
                <th scope="row" className="text-left font-normal tabular-nums">{day.date.slice(5)}</th>
                {day.hours.map((reading) => {
                  const value = reading.energyKwh
                  const label = describeHour(day.date, reading)
                  const color = value != null && value > 0
                    ? `color-mix(in oklab, var(--chart-2) ${20 + 80 * value / maximum}%, var(--background))`
                    : undefined
                  const select = () => setActive({ date: day.date, hour: reading.hour })
                  const cell = reading.status === "future"
                    ? "border-transparent"
                    : reading.status === "missing"
                      ? "border-dashed border-muted-foreground/60"
                      : "border-border bg-muted"
                  return (
                    <td key={reading.hour}>
                      <button
                        type="button"
                        aria-label={label}
                        onMouseEnter={select}
                        onFocus={select}
                        onClick={select}
                        className={`block h-6 w-full rounded-sm border focus-visible:outline-2 focus-visible:outline-ring ${cell}`}
                        style={{ backgroundColor: color }}
                      />
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-sm" aria-live="polite">
        {active && activeHour ? describeHour(active.date, activeHour) : "选择格子查看用电量和采样覆盖率"}
      </p>
      <p className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <span aria-hidden className="h-3 w-12 rounded-sm bg-linear-to-r from-muted to-[var(--chart-2)]" />
          0–{energyFormat.format(maximum)} kWh
        </span>
        <span className="inline-flex items-center gap-1">
          <span aria-hidden className="size-3 rounded-sm border border-dashed border-muted-foreground/60" />
          缺少采样
        </span>
        <span>空白为尚未到达</span>
      </p>
    </>
  )
}
