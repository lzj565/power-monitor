import { Alert, Skeleton, Toast } from "./Feedback"
import { useEffect, useState } from "react"
import type { FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { SunMoon } from "lucide-react"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

type Config = {
  peakStart: string
  peakEnd: string
  annualLimits: number[]
  peakPrices: (number | null)[]
  valleyPrices: (number | null)[]
}
type Settings = { config: Config; preset: Config }

const inputClass = "w-full min-w-0 rounded-md border bg-background px-2 py-2"

async function request(
  method: "GET" | "PUT",
  body?: string
): Promise<Settings> {
  const response = await fetch("/api/settings/tariff", {
    method,
    headers: {
      "Content-Type": "application/json",
    },
    body,
    signal: AbortSignal.timeout(10000),
  })
  if (!response.ok)
    throw Error((await response.text()).trim() || "配置请求失败")
  return response.json() as Promise<Settings>
}

function TariffTimeline({ peakStart, peakEnd }: Config) {
  function minutes(time: string) {
    const [hours, minutes] = time.split(":").map(Number)
    return hours * 60 + minutes
  }
  const start = minutes(peakStart)
  const end = minutes(peakEnd)
  if (!peakStart || !peakEnd || start === end)
    return <Alert>请设置不同的峰段开始和结束时间。</Alert>
  const ranges =
    start < end
      ? [[start, end]]
      : [
          [0, end],
          [start, 1440],
        ]
  return (
    <div className="sm:col-span-2">
      <div className="mb-2 flex gap-4 text-xs">
        <span className="metric-label" data-tone="peak">
          峰段
        </span>
        <span className="metric-label" data-tone="valley">
          谷段
        </span>
      </div>
      <div
        aria-hidden
        className="relative h-3 overflow-hidden rounded-full bg-(--chart-usage-valley)"
      >
        {ranges.map(([left, right]) => (
          <span
            key={left}
            className="absolute inset-y-0 bg-(--chart-usage-peak)"
            style={{
              left: left / 14.4 + "%",
              width: (right - left) / 14.4 + "%",
            }}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted-foreground tabular-nums">
        {["00", "06", "12", "18", "24"].map((hour) => (
          <span key={hour}>{hour}:00</span>
        ))}
      </div>
    </div>
  )
}
export default function TariffSettings() {
  const [settings, setSettings] = useState<Settings>()
  const [status, setStatus] = useState("")
  const [busy, setBusy] = useState(false)
  const config = settings?.config
  useEffect(() => {
    let active = true
    let timer: number
    async function load() {
      try {
        const value = await request("GET")
        if (active) {
          setSettings(value)
          setStatus("")
        }
      } catch {
        if (active) {
          setStatus("暂时无法读取配置，正在重试")
          timer = window.setTimeout(load, 5000)
        }
      }
    }
    void load()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [])
  function update(config: Config) {
    setSettings((current) => current && { ...current, config })
    setStatus("")
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setStatus("")
    try {
      setSettings(await request("PUT", JSON.stringify(config)))
      if (config) setStatus("峰谷电配置已保存")
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "配置请求失败")
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card>
      <CardHeader className="gap-2 border-b">
        <CardTitle className="flex items-center gap-3 text-xl">
          <SunMoon
            className="size-5 text-muted-foreground"
            aria-hidden="true"
          />
          峰谷电配置
        </CardTitle>
        <CardDescription>
          杭州低压一户一表居民预设。当前电费统计仅按第一档峰谷单价估算。
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="grid gap-5 text-sm" onSubmit={submit}>
          {config ? (
            <>
              <fieldset
                disabled={busy}
                className="grid min-w-0 gap-3 rounded-lg border bg-muted/30 p-4 sm:grid-cols-2"
              >
                <legend className="px-1 font-semibold">峰谷时段</legend>
                <label className="grid gap-2">
                  峰段开始
                  <input
                    className={inputClass}
                    type="time"
                    required
                    value={config.peakStart}
                    onChange={(event) =>
                      update({ ...config, peakStart: event.target.value })
                    }
                  />
                </label>
                <label className="grid gap-2">
                  峰段结束
                  <input
                    className={inputClass}
                    type="time"
                    required
                    value={config.peakEnd}
                    onChange={(event) =>
                      update({ ...config, peakEnd: event.target.value })
                    }
                  />
                </label>
                <TariffTimeline {...config} />
                <p className="text-muted-foreground sm:col-span-2">
                  谷段 {config.peakEnd}–
                  {config.peakEnd > config.peakStart ? "次日 " : ""}
                  {config.peakStart}
                  {config.peakStart > config.peakEnd && " · 峰段跨午夜"}
                </p>
              </fieldset>
              <section
                aria-label="年度阶梯电价"
                className="overflow-hidden rounded-lg border"
              >
                <h2 className="border-b bg-muted/40 px-4 py-3 font-semibold">
                  年度阶梯电价
                </h2>
                {[0, 1, 2].map((index) => (
                  <fieldset
                    disabled={busy}
                    key={index}
                    className="grid min-w-0 grid-cols-2 gap-3 border-b p-4 last:border-b-0 sm:grid-cols-[4rem_1.25fr_1fr_1fr] sm:items-end"
                  >
                    <legend className="sr-only">第 {index + 1} 档</legend>
                    <span
                      aria-hidden="true"
                      className="col-span-2 self-center font-semibold sm:col-span-1"
                    >
                      第 {index + 1} 档
                    </span>
                    {index < 2 ? (
                      <label className="col-span-2 grid gap-2 sm:col-span-1">
                        年累计上限（kWh）
                        <input
                          className={inputClass}
                          type="number"
                          step="any"
                          required
                          min="0"
                          value={
                            Number.isNaN(config.annualLimits[index])
                              ? ""
                              : config.annualLimits[index]
                          }
                          onChange={(event) => {
                            const limits = [...config.annualLimits]
                            limits[index] = event.target.valueAsNumber
                            update({ ...config, annualLimits: limits })
                          }}
                        />
                      </label>
                    ) : (
                      <p className="col-span-2 self-end text-muted-foreground sm:col-span-1">
                        超过第二档上限的部分
                      </p>
                    )}
                    {(["peakPrices", "valleyPrices"] as const).map((key) => (
                      <label className="grid gap-2" key={key}>
                        {key === "peakPrices" ? "峰价" : "谷价"}（元/kWh）
                        <input
                          className={inputClass}
                          type="number"
                          step="any"
                          required
                          min="0"
                          value={config[key][index] ?? ""}
                          onChange={(event) => {
                            const prices = [...config[key]]
                            prices[index] =
                              event.target.value === ""
                                ? null
                                : event.target.valueAsNumber
                            update({ ...config, [key]: prices })
                          }}
                        />
                      </label>
                    ))}
                  </fieldset>
                ))}
              </section>
              <p className="text-muted-foreground">
                多人口优惠、合表和不足一年的分档折算请以供电账户规则为准。
              </p>
            </>
          ) : (
            !status && <Skeleton />
          )}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-4">
            {settings && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => update(settings.preset)}
              >
                恢复杭州预设
              </Button>
            )}
            <Button type="submit" disabled={busy || !config}>
              {busy ? "正在处理" : "保存配置"}
            </Button>
          </div>
          {status &&
            (status === "峰谷电配置已保存" ? (
              <Toast>{status}</Toast>
            ) : (
              <Alert>{status}</Alert>
            ))}
        </form>
      </CardContent>
    </Card>
  )
}
