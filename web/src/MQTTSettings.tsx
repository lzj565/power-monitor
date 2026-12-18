import { Alert, Skeleton, Toast } from "./Feedback"
import { useEffect, useRef, useState } from "react"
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
  broker: "例如 10.0.0.6:1883",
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
    throw new Error(
      result?.message ??
        "请检查" + (field ? (fields[field] ?? "密码") : "表单内容")
    )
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
  const [offline, setOffline] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [remaining, setRemaining] = useState(30)
  useEffect(() => {
    if (!scanning) return
    const timer = setInterval(
      () => setRemaining((value) => Math.max(0, value - 1)),
      1000
    )
    return () => clearInterval(timer)
  }, [scanning])
  const [topics, setTopics] = useState<string[]>()
  const scan = useRef<AbortController | null>(null)
  const [identity, setIdentity] = useState<Settings>()

  useEffect(() => {
    let active = true
    let timer: number
    async function poll() {
      try {
        const latest = await request("GET")
        if (active) {
          setIdentity((current) => current ?? latest)
          setConfig((current) =>
            current ? { ...current, status: latest.status } : latest
          )
          setOffline(false)
        }
      } catch {
        if (active) setOffline(true)
      } finally {
        if (active) timer = window.setTimeout(poll, 5000)
      }
    }
    void poll()
    return () => {
      active = false
      clearTimeout(timer)
      scan.current?.abort()
    }
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setMessage("")
    try {
      if (config) {
        const { broker, topic, clientId, username, periodSeconds } = config
        const saved = await request(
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
        setIdentity(saved)
        setConfig(saved)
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

  async function discover() {
    if (!config) return
    const controller = new AbortController()
    scan.current = controller
    setRemaining(30)
    setScanning(true)
    setTopics(undefined)
    setMessage("")
    try {
      const response = await fetch(endpoint + "/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          broker: config.broker,
          username: config.username,
          password,
          clearPassword,
        }),
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(45000),
        ]),
      })
      if (!response.ok)
        throw new Error((await response.text()).trim() || "发现设备失败")
      setTopics(await response.json())
    } catch (error) {
      if (!controller.signal.aborted)
        setMessage(error instanceof Error ? error.message : "发现设备失败")
    } finally {
      if (!controller.signal.aborted) setScanning(false)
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
            if (key === "broker" || key === "username") setTopics(undefined)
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
        {config && (
          <Badge
            variant={config.status === "subscribed" ? "secondary" : "outline"}
          >
            {states[config.status]}
          </Badge>
        )}
        {config && (
          <p className="w-full text-sm text-muted-foreground">
            {config.status === "subscribed"
              ? "已连接服务器，正在监听设备上报。"
              : config.status === "unconfigured"
                ? "填写服务器地址和订阅主题，保存后自动连接。"
                : config.status === "retrying"
                  ? "请检查服务器地址、访问凭据和主题权限。"
                  : "正在建立连接并订阅主题。"}
          </p>
        )}
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-6">
          {config ? (
            <>
              <fieldset
                disabled={scanning || busy}
                className="grid min-w-0 gap-4 sm:grid-cols-2"
              >
                <legend className="mb-3 font-semibold">连接与订阅</legend>
                {field("broker")}
                {field("clientId")}
                {field("topic")}
                {field("periodSeconds")}
                <div className="grid min-w-0 justify-items-start gap-2 sm:col-span-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={discover}
                    disabled={!config.broker}
                  >
                    {scanning
                      ? remaining
                        ? `正在监听设备上报（${remaining} 秒）`
                        : "正在获取结果…"
                      : "发现设备主题"}
                  </Button>
                  {topics?.map((topic) => (
                    <Button
                      key={topic}
                      className="h-auto max-w-full wrap-anywhere whitespace-normal"
                      type="button"
                      variant="outline"
                      onClick={() => setConfig({ ...config, topic })}
                    >
                      {topic}
                    </Button>
                  ))}
                  {topics?.length === 0 && (
                    <p role="status" className="text-sm">
                      监听期间未收到电量上报。可手动填写主题，或在设备上报时重试。
                    </p>
                  )}
                </div>
              </fieldset>
              <fieldset
                disabled={scanning || busy}
                className="grid min-w-0 gap-4 rounded-lg border bg-muted/30 p-4 sm:grid-cols-2"
              >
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
                      config.hasPassword
                        ? config.broker === identity?.broker &&
                          config.username === identity?.username
                          ? "留空保留当前密码"
                          : "请输入新目标的密码或勾选无密码连接"
                        : "可留空"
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
                    使用无密码连接（保存后清除原密码）
                  </label>
                )}
              </fieldset>
            </>
          ) : (
            !message && <Skeleton />
          )}
          <Button
            className="justify-self-end"
            type="submit"
            disabled={busy || scanning || !config}
          >
            {busy ? "正在处理" : "保存配置"}
          </Button>
          {offline && (
            <p role="status" className="text-sm">
              无法读取连接状态，正在重试
            </p>
          )}
          {message &&
            (message === "配置已保存" ? (
              <Toast>{message}</Toast>
            ) : (
              <Alert>{message}</Alert>
            ))}
        </form>
      </CardContent>
    </Card>
  )
}
