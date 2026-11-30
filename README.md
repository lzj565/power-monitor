# power-monitor

[需求与设计](docs/requirements.md)

## 本地运行

需要 Go 1.24 和支持 Vite 8 的 Node.js。

```sh
npm --prefix web ci
npm --prefix web run build
go run .
```

打开 http://localhost:8080。启动前在运行环境中注入 `POWER_MQTT_PASSWORD`（如果 Broker 要求密码）。

| 环境变量 | 默认值 |
|---|---|
| `POWER_MQTT_BROKER` | `tcp://10.0.0.6:1883` |
| `POWER_MQTT_TOPIC` | `tele/tasmota_886527/SENSOR` |
| `POWER_MQTT_USER` | `lzj` |
| `POWER_MQTT_CLIENT_ID` | `power-monitor-<主机名>` |
| `POWER_DB` | `./data/power-monitor.db` |
| `POWER_TIMEZONE` | `Asia/Shanghai` |
| `POWER_PERIOD_SECONDS` | `300` |
| `POWER_LISTEN` | `:8080` |
| `POWER_WEB_ROOT` | `web/dist` |

开发界面运行 `npm --prefix web run dev`，Vite 会把 API 请求代理到本地 8080。运行 `go test ./...` 检查采集和统计。

## 在网页中修改 MQTT

启动前通过运行环境注入独立且随机的 `POWER_ADMIN_TOKEN`。打开仪表盘右上角的「设置」并输入令牌。局域网访问请通过 HTTPS 反向代理，转发同源的页面和 API 请求，并保留 Authorization 请求头。未设置令牌时，配置 API 停用。

首次打开设置显示环境变量和默认值。保存后配置优先从 SQLite 读取，连接自动按新配置重新建立。Broker 地址格式为 `tcp://主机:端口` 或 `ssl://主机:端口`。密码保存在 SQLite 中，新建数据库仅当前用户可读写。对既有数据库、WAL 文件和备份也应限制文件访问。
