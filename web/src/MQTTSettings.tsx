import { useEffect, useState } from "react"
import type { FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { RadioTower } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

type Settings = {
  broker: string
  topic: string
  clientId: string
  username: string
  periodSeconds: number
  hasPassword: boolean
  status: "connecting" | "subscribed" | "retrying" | "unconfigured"
}

const endpoint = "/api/settings/mqtt"
const fields = {
  broker: "Broker 地址与端口",
  topic: "订阅主题",
  clientId: "客户端 ID",
  username: "用户名",
  periodSeconds: "预期上报周期（秒）",
}
const states = {
  connecting: "正在连接",
  subscribed: "已订阅",
  retrying: "连接或订阅失败，正在重试",
  unconfigured: "未配置",
}
const placeholders: Partial<Record<keyof typeof fields, string>> = {
  broker: "例如 tcp://192.168.1.10:1883",
  topic: "例如 tele/tasmota_xxxxxx/SENSOR",
  username: "可选，匿名连接可留空",
}
const input =
  "min-w-0 rounded-md border bg-background px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"

async function request(method: "GET" | "PUT", body?: string) {
  const response = await fetch(endpoint, {
    method,
    body,
    headers: {
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(15000),
  })
  if (response.status === 400) {
    const result = await response.json().catch(() => null)
    const field = result?.field as keyof typeof fields | undefined
    throw new Error("请检查" + (field ? (fields[field] ?? "密码") : "表单内容"))
  }
  if (!response.ok) throw new Error("配置请求失败")
  return response.json() as Promise<Settings>
}

export default function MQTTSettings() {
  const [config, setConfig] = useState<Settings>()
  const [password, setPassword] = useState("")
  const [clearPassword, setClearPassword] = useState(false)
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    request("GET")
      .then((value) => {
        if (active) setConfig(value)
      })
      .catch((error) => {
        if (active)
          setMessage(error instanceof Error ? error.message : "无法读取配置")
      })
    const timer = window.setInterval(async () => {
      try {
        const latest = await request("GET")
        if (active)
          setConfig(
            (current) => current && { ...current, status: latest.status }
          )
      } catch {
        if (active) setMessage("暂时无法读取连接状态")
      }
    }, 5000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setMessage("")
    try {
      if (config) {
        const { broker, topic, clientId, username, periodSeconds } = config
        setConfig(
          await request(
            "PUT",
            JSON.stringify({
              broker,
              topic,
              clientId,
              username,
              periodSeconds,
              password,
              clearPassword,
            })
          )
        )
        setPassword("")
        setClearPassword(false)
        setMessage("配置已保存")
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "请求失败")
    } finally {
      setBusy(false)
    }
  }

  function field(key: keyof typeof fields) {
    if (!config) return null
    return (
      <label className="grid min-w-0 gap-1.5 text-sm">
        {fields[key]}
        <input
          className={input}
          type={key === "periodSeconds" ? "number" : "text"}
          min={key === "periodSeconds" ? 1 : undefined}
          required={key !== "username"}
          placeholder={placeholders[key]}
          value={Number.isNaN(config[key]) ? "" : config[key]}
          onChange={(event) => {
            const value =
              key === "periodSeconds"
                ? event.currentTarget.valueAsNumber
                : event.currentTarget.value
            setConfig({ ...config, [key]: value })
          }}
        />
      </label>
    )
  }

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-3 border-b">
        <CardTitle className="flex items-center gap-3 text-xl">
          <RadioTower
            className="size-5 text-muted-foreground"
            aria-hidden="true"
          />
          MQTT 配置
        </CardTitle>
        {config && <Badge variant="outline">{states[config.status]}</Badge>}
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-6">
          {config ? (
            <>
              <fieldset className="grid min-w-0 gap-4 sm:grid-cols-2">
                <legend className="mb-3 font-semibold">连接与订阅</legend>
                {field("broker")}
                {field("clientId")}
                {field("topic")}
                {field("periodSeconds")}
              </fieldset>
              <fieldset className="grid min-w-0 gap-4 rounded-lg border bg-muted/30 p-4 sm:grid-cols-2">
                <legend className="px-1 font-semibold">连接凭据</legend>
                {field("username")}
                <label className="grid gap-1.5 text-sm">
                  密码
                  <input
                    className={input}
                    type="password"
                    autoComplete="new-password"
                    value={password}
                    disabled={clearPassword}
                    placeholder={
                      config.hasPassword ? "留空保留当前密码" : "可留空"
                    }
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </label>
                {config.hasPassword && (
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={clearPassword}
                      onChange={(event) => {
                        setClearPassword(event.target.checked)
                        setPassword("")
                      }}
                    />
                    清除已保存的密码
                  </label>
                )}
              </fieldset>
            </>
          ) : (
            !message && (
              <p className="text-sm text-muted-foreground">正在读取配置</p>
            )
          )}
          <Button
            className="justify-self-end"
            type="submit"
            disabled={busy || !config}
          >
            {busy ? "正在处理" : "保存配置"}
          </Button>
          {message && (
            <p role="status" className="text-sm text-muted-foreground">
              {message}
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  )
}
