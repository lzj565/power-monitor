import { useEffect, useState } from "react"
import type { FormEvent } from "react"
import { Button } from "@/components/ui/button"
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
  token: string,
  body?: string
): Promise<Settings> {
  const response = await fetch("/api/settings/tariff", {
    method,
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body,
    signal: AbortSignal.timeout(10000),
  })
  if (response.status === 401) throw Error("管理员令牌无效")
  if (response.status === 503) throw Error("服务端尚未启用设置")
  if (!response.ok)
    throw Error((await response.text()).trim() || "配置请求失败")
  return response.json() as Promise<Settings>
}

export default function TariffSettings({ token }: { token: string }) {
  const [settings, setSettings] = useState<Settings>()
  const [status, setStatus] = useState("")
  const [busy, setBusy] = useState(false)
  const config = settings?.config
  useEffect(() => {
    let active = true
    request("GET", token)
      .then((value) => {
        if (active) setSettings(value)
      })
      .catch((error) => {
        if (active)
          setStatus(error instanceof Error ? error.message : "无法读取配置")
      })
    return () => {
      active = false
    }
  }, [token])
  function update(config: Config) {
    setSettings((current) => current && { ...current, config })
    setStatus("")
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setStatus("")
    try {
      setSettings(await request("PUT", token, JSON.stringify(config)))
      if (config) setStatus("峰谷电配置已保存")
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "配置请求失败")
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card className="mt-3">
      <CardHeader>
        <CardTitle>峰谷电配置</CardTitle>
        <CardDescription>
          杭州低压一户一表居民预设。峰谷合计电量按自然年累进分档。
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="grid gap-4 text-sm" onSubmit={submit}>
          {config ? (
            <>
              <div className="grid max-w-md grid-cols-2 gap-3">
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
              </div>
              <p className="text-muted-foreground">
                谷段 {config.peakEnd}–
                {config.peakEnd > config.peakStart ? "次日 " : ""}
                {config.peakStart}
                {config.peakStart > config.peakEnd && " · 峰段跨午夜"}
              </p>
              {[0, 1, 2].map((index) => (
                <fieldset
                  key={index}
                  className="grid grid-cols-2 gap-3 rounded-lg border p-3 sm:grid-cols-3"
                >
                  <legend className="px-2">第 {index + 1} 档</legend>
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
              <p className="text-muted-foreground">
                多人口优惠、合表和不足一年的分档折算请以供电账户规则为准。
              </p>
            </>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy || !config}>
              {busy ? "正在处理" : "保存配置"}
            </Button>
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
          </div>
          {status && <p role="status">{status}</p>}
        </form>
      </CardContent>
    </Card>
  )
}
