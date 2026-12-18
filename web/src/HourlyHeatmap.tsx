import { useState } from "react"

type HourReading = {
  hour: number
  energyKwh: number | null
  coverage: number | null
  status: "available" | "missing" | "future"
}

export type HourlyDay = { date: string; hours: HourReading[] }

const hourLabel = (hour: number) => String(hour).padStart(2, "0")
const energyFormat = new Intl.NumberFormat("zh-CN", {
  maximumFractionDigits: 3,
})

function describeHour(date: string, reading: HourReading) {
  const time = `${date} ${hourLabel(reading.hour)}:00`
  if (reading.status === "future") return `${time} · 尚未到达`
  if (reading.energyKwh == null || reading.coverage == null)
    return `${time} · 缺少采样`
  return `${time} · ${energyFormat.format(reading.energyKwh)} kWh · 覆盖率 ${(reading.coverage * 100).toFixed(1)}%`
}

export default function HourlyHeatmap({
  days,
}: {
  days: HourlyDay[]
}) {
  const [active, setActive] = useState<{ date: string; hour: number }>()
  const [focus, setFocus] = useState({ date: days[0]?.date, hour: 0 })
  const activeHour = days
    .find((day) => day.date === active?.date)
    ?.hours.find((reading) => reading.hour === active?.hour)
  const maximum = Math.max(
    0,
    ...days.flatMap((day) => day.hours.map((hour) => hour.energyKwh ?? 0))
  )
  return (
    <>
      <div
        className="overflow-x-auto pb-2"
        role="region"
        aria-label="近 7 天每小时 用电热力图"
      >
        <table className="w-full min-w-[42rem] table-fixed border-separate border-spacing-1 text-xs">
          <thead>
            <tr>
              <th
                className="sticky left-0 z-10 w-12 bg-card text-left"
                scope="col"
              >
                日期
              </th>
              {Array.from({ length: 24 }, (_, hour) => (
                <th
                  key={hour}
                  scope="col"
                  className="font-normal text-muted-foreground"
                >
                  {hourLabel(hour)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {days.map((day, row) => (
              <tr key={day.date}>
                <th
                  scope="row"
                  className="sticky left-0 z-10 bg-card text-left font-normal tabular-nums"
                >
                  {day.date.slice(5)}
                </th>
                {day.hours.map((reading) => {
                  const value = reading.energyKwh
                  const label = describeHour(day.date, reading)
                  const color =
                    value != null && value > 0
                      ? `color-mix(in oklab, var(--chart-2) ${20 + (80 * value) / maximum}%, var(--background))`
                      : undefined
                  const select = () =>
                    setActive({ date: day.date, hour: reading.hour })
                  const cell =
                    reading.status === "future"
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
                        tabIndex={
                          (days.some((d) => d.date === focus.date)
                            ? focus.date
                            : days[0]?.date) === day.date &&
                          focus.hour === reading.hour
                            ? 0
                            : -1
                        }
                        aria-pressed={active?.date === day.date && active?.hour === reading.hour}
                        data-cell={row * 24 + reading.hour}
                        onFocus={() => {
                          select()
                          setFocus({ date: day.date, hour: reading.hour })
                        }}
                        onKeyDown={(event) => {
                          const moves: Record<string, number[]> = {
                            ArrowLeft: [0, -1],
                            ArrowRight: [0, 1],
                            ArrowUp: [-1, 0],
                            ArrowDown: [1, 0],
                          }
                          const move = moves[event.key]
                          if (!move) return
                          event.preventDefault()
                          const r = Math.max(
                            0,
                            Math.min(days.length - 1, row + move[0])
                          )
                          const h = Math.max(
                            0,
                            Math.min(23, reading.hour + move[1])
                          )
                          event.currentTarget
                            .closest("table")
                            ?.querySelector<HTMLButtonElement>(
                              `[data-cell="${r * 24 + h}"]`
                            )
                            ?.focus()
                        }}
                        onClick={select}
                        className={`block aria-pressed:ring-2 aria-pressed:ring-foreground h-7 w-full rounded-sm border focus-visible:outline-2 focus-visible:outline-ring ${cell}`}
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
        {active && activeHour
          ? describeHour(active.date, activeHour)
          : "选择格子查看用电量和采样覆盖率"}
      </p>
      <p className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <span
            aria-hidden
            className="h-3 w-12 rounded-sm bg-linear-to-r from-muted to-[var(--chart-2)]"
          />
          0–{energyFormat.format(maximum)} kWh
        </span>
        <span className="inline-flex items-center gap-1">
          <span
            aria-hidden
            className="size-3 rounded-sm border border-dashed border-muted-foreground/60"
          />
          缺少采样
        </span>
        <span>空白为尚未到达</span>
      </p>
    </>
  )
}
