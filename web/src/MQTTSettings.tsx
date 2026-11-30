import { useEffect, useState } from "react"
import type { FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

type Settings = {
  broker: string
  topic: string
  clientId: string
  username: string
  periodSeconds: number
  hasPassword: boolean
  status: "connecting" | "subscribed" | "retrying"
}

const endpoint = "/api/settings/mqtt"
const fields = {
  broker: "Broker 地址与端口",
  topic: "订阅主题",
  clientId: "客户端 ID",
  username: "用户名",
  periodSeconds: "预期上报周期（秒）",
}
const states = { connecting: "正在连接", subscribed: "已订阅", retrying: "连接或订阅失败，正在重试" }
const input = "min-w-0 rounded-md border bg-background px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"

export default function MQTTSettings() {
  const [token, setToken] = useState("")
  const [loadedToken, setLoadedToken] = useState("")
  const [config, setConfig] = useState<Settings>()
  const [password, setPassword] = useState("")
  const [clearPassword, setClearPassword] = useState(false)
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)

  async function request(method: "GET" | "PUT", credential: string, body?: string) {
    const response = await fetch(endpoint, {
      method, body,
      headers: { Authorization: "Bearer " + credential, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15000),
    })
    if (response.status === 401) throw new Error("管理员令牌无效")
    if (response.status === 503) throw new Error("服务端尚未启用配置接口")
    if (response.status === 400) {
      const result = await response.json().catch(() => null)
      const field = result?.field as keyof typeof fields | undefined
      throw new Error("请检查" + (field ? fields[field] ?? "密码" : "表单内容"))
    }
    if (!response.ok) throw new Error("配置请求失败")
    return response.json() as Promise<Settings>
  }

  useEffect(() => {
    if (!loadedToken) return
    let active = true
    const timer = window.setInterval(async () => {
      try {
        const latest = await request("GET", loadedToken)
        if (active) setConfig(current => current && { ...current, status: latest.status })
      } catch {
        if (active) setMessage("暂时无法读取连接状态")
      }
    }, 5000)
    return () => { active = false; clearInterval(timer) }
  }, [loadedToken])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setMessage("")
    try {
      if (config) {
        const { broker, topic, clientId, username, periodSeconds } = config
        setConfig(await request("PUT", loadedToken, JSON.stringify({ broker, topic, clientId, username, periodSeconds, password, clearPassword })))
        setPassword("")
        setClearPassword(false)
        setMessage("配置已保存")
      } else {
        setConfig(await request("GET", token))
        setLoadedToken(token)
        setToken("")
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "请求失败")
    } finally {
      setBusy(false)
    }
  }

  return <main className="mx-auto max-w-2xl space-y-5 px-4 py-8">
    <a href="#" className="text-sm text-muted-foreground hover:underline">返回仪表盘</a>
    <Card>
      <CardHeader>
        <CardTitle>MQTT 设置</CardTitle>
        <CardDescription>{config ? states[config.status] : "输入管理员令牌以读取和编辑配置"}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-4">
          {config ? <>
            {(Object.keys(fields) as Array<keyof typeof fields>).map(key => <label className="grid gap-1.5 text-sm" key={key}>
              {fields[key]}
              <input className={input} type={key === "periodSeconds" ? "number" : "text"} min={key === "periodSeconds" ? 1 : undefined}
                required={key !== "username"} value={Number.isNaN(config[key]) ? "" : config[key]} onChange={event => {
                  const value = key === "periodSeconds" ? event.currentTarget.valueAsNumber : event.currentTarget.value
                  setConfig({ ...config, [key]: value })
                }} />
            </label>)}
            <label className="grid gap-1.5 text-sm">
              密码
              <input className={input} type="password" autoComplete="new-password" value={password} disabled={clearPassword}
                placeholder={config.hasPassword ? "留空保留当前密码" : "可留空"} onChange={event => setPassword(event.target.value)} />
            </label>
            {config.hasPassword && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={clearPassword} onChange={event => { setClearPassword(event.target.checked); setPassword("") }} />清除已保存的密码</label>}
          </> : <label className="grid gap-1.5 text-sm">管理员令牌
            <input className={input} type="password" required autoComplete="off" value={token} onChange={event => setToken(event.target.value)} />
          </label>}
          <Button className="justify-self-start" type="submit" disabled={busy}>{busy ? "正在处理" : config ? "保存配置" : "打开设置"}</Button>
          {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
        </form>
      </CardContent>
    </Card>
  </main>
}
