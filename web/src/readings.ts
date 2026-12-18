import { useState, useEffect } from "react"
export type Day = { date: string; energyKwh: number | null; status: DayStatus }
export type UsageTotals = {
  peakKwh: number | null
  valleyKwh: number | null
  peakCost: number | null
  valleyCost: number | null
  totalCost: number | null
  coverage: number
}
export type UsageDay = UsageTotals & { date: string }
export type TimeOfUse = {
  days: UsageDay[]
  total: UsageTotals
  peakStart: string
  peakEnd: string
  peakPrice: number
  valleyPrice: number
}

export type Latest = { sampledAt: string } & Record<
  | "total"
  | "power"
  | "voltage"
  | "current"
  | "frequency"
  | "factor"
  | "apparent"
  | "reactive"
  | "temperature",
  number | null
>
export type Summary = {
  latest: Latest | null
  tariffPeriod: "peak" | "valley" | null
  status: "empty" | "current" | "stale"
  today: Day
  yesterday: Day
}
export type History = {
  days: Day[]
  counts: Record<Day["status"], number>
  availableKwh: number | null
  completeKwh: number | null
}
export type Point = { time: string; watts: number | null }

export type DayStatus = "complete" | "partial" | "in_progress" | "missing"
const number = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 3 })
export const display = (value?: number | null) =>
  value == null ? "—" : number.format(value)
export function useReading<T>(path: string, refreshMs = 30000) {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{
    path: string
    data?: T
    error?: boolean
    updatedAt?: number
  }>()
  useEffect(() => {
    if (!path) return
    const abort = new AbortController()
    let loading = false
    async function update() {
      if (loading || document.hidden) return
      loading = true
      try {
        const response = await fetch(path, {
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(10000)]),
        })
        if (!response.ok) throw new Error(String(response.status))
        const data: T = await response.json()
        if (!abort.signal.aborted)
          setState({ path, data, updatedAt: Date.now() })
      } catch {
        if (!abort.signal.aborted)
          setState((old) => ({
            ...(old?.path === path ? old : {}),
            path,
            error: true,
          }))
      } finally {
        loading = false
      }
    }
    void update()
    const timer = window.setInterval(update, refreshMs)
    document.addEventListener("visibilitychange", update)
    window.addEventListener("online", update)
    return () => {
      abort.abort()
      clearInterval(timer)
      document.removeEventListener("visibilitychange", update)
      window.removeEventListener("online", update)
    }
  }, [path, refreshMs, attempt])
  return state?.path === path
    ? { ...state, retry: () => setAttempt((n) => n + 1) }
    : undefined
}

export function useChartPreference<T extends string>(
  chartId: string,
  defaultChart: T,
  alternateChart: T
) {
  const key = "power-monitor:chart:" + chartId
  const [chart, setChart] = useState<T>(() => {
    try {
      const saved = window.localStorage.getItem(key)
      if (saved === alternateChart) return alternateChart
    } catch {
      // Storage may be unavailable in this browser context.
    }
    return defaultChart
  })

  function selectChart(value: string) {
    if (value !== defaultChart && value !== alternateChart) return
    setChart(value === alternateChart ? alternateChart : defaultChart)
    try {
      window.localStorage.setItem(key, value)
    } catch {
      // Keep the selection for this page even if it cannot be saved.
    }
  }

  return [chart, selectChart] as const
}
