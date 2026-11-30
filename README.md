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

## 导航与峰谷电配置

「实时监控」展示最新电力读数和今日功率。「用电统计」展示每日用电及近 7 天、近 30 天合计。「设置」用标签页切换 MQTT 与峰谷电配置，均使用 `POWER_ADMIN_TOKEN`。

峰谷电配置默认使用杭州低压一户一表居民预设。峰段 08:00–22:00，谷段 22:00–次日 08:00。按自然年合计峰谷用电量累进分档，阈值为 2760 和 4800 kWh，三档峰/谷单价分别为 0.568/0.288、0.618/0.338 和 0.868/0.588 元/kWh。可修改时间、上限及单价，点击保存后生效。多人口优惠、合表和不足一年折算以供电账户规则为准。[国网浙江供电公司政策答复](https://www.yw.gov.cn/art/2023/9/13/art_1229142865_1807076.html)

重启时自动迁移到 SQLite v3，保留采样及 MQTT 配置。每日用电按原电量统计口径显示。峰谷统计使用当前配置的第一档单价估算电费，并显示有效采样覆盖率。年度阶梯档位暂不参与估算。
