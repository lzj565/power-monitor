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
| `POWER_MQTT_CLIENT_ID` | `power-monitor-<主机名>`（无法获取主机名时为 `power-monitor`） |
| `POWER_DB` | `./data/power-monitor.db` |
| `POWER_TIMEZONE` | `Asia/Shanghai` |
| `POWER_PERIOD_SECONDS` | `300` |
| `POWER_LISTEN` | `:8080` |

开发界面运行 `npm --prefix web run dev`，Vite 会把 API 请求代理到本地 8080。运行 `go test ./...` 检查采集和统计。

## Linux 服务器部署

推送 `v` 开头的 tag 会自动构建 Linux amd64 和 arm64 单文件二进制，并在 GitHub Releases 发布。前端文件已嵌入二进制，无需在服务器安装 Go 或 Node.js。也可以在 GitHub Actions 手动选择已有 tag 发布。

在服务器下载仓库中的 `deploy.sh`，然后执行：

```sh
chmod +x deploy.sh
sudo POWER_LISTEN=:8090 ./deploy.sh install v1.2.3
```

省略版本会安装最新 Release。安装后可参考 [power-monitor.env.example](power-monitor.env.example) 编辑 `/etc/power-monitor` 配置监听端口和 MQTT 参数，然后执行 `sudo systemctl restart power-monitor`。单机部署下 `POWER_MQTT_CLIENT_ID` 默认取 `power-monitor-<主机名>`，无需显式设置即可保持固定；如需跨机迁移时保留同一 ID，可在配置文件中取消注释 `POWER_MQTT_CLIENT_ID` 或在网页设置中保存。程序、服务和常用维护命令如下：

```sh
sudo ./deploy.sh update                 # 更新到最新 Release
sudo ./deploy.sh update v1.2.3          # 安装指定版本
sudo ./deploy.sh status                 # 查看服务状态
sudo ./deploy.sh logs                   # 查看最近日志
sudo ./deploy.sh uninstall              # 卸载服务和程序，保留配置与数据库
```

SQLite 数据库存放于 `/var/lib/power-monitor/power-monitor.db`。卸载保留数据库和 `/etc/power-monitor`，便于重新安装后继续使用。该部署脚本面向使用 systemd 的 Linux 服务器。

## Docker 部署（Alpine）

仓库提供基于 `alpine:3.21` 的多阶段 [Dockerfile](Dockerfile) 与 [docker-compose.yaml](docker-compose.yaml)：

```sh
docker compose up -d --build
```

打开 http://localhost:8080。可通过同目录 `.env` 或环境变量覆盖 `POWER_PORT`、`POWER_MQTT_BROKER`、`POWER_MQTT_TOPIC`、`POWER_MQTT_USER`、`POWER_MQTT_PASSWORD` 与 `POWER_MQTT_CLIENT_ID`（默认固定为 `power-monitor-docker`）。

- **持久化目录**：SQLite 启用了 WAL 模式（包含 `.db`、`.db-wal`、`.db-shm`），默认通过命名卷 `power-monitor-data` 挂载整个 `/data` 目录；切勿只挂载单个 `.db` 文件。若改为宿主机目录 `./data:/data`，请提前确保宿主机目录对容器内 UID `1000` 可写（`mkdir -p data && chown 1000:1000 data`）。
- **同机 MQTT Broker**：若 Broker 运行在宿主机 `127.0.0.1:1883`，请将 `POWER_MQTT_BROKER` 改为宿主机局域网 IP、`host.docker.internal` 或改用 `network_mode: host`。

## 在网页中修改 MQTT

从侧栏打开「设置」，即可读取和保存配置。任何能访问服务的客户端都可修改设置。

首次打开设置显示环境变量和默认值。保存后配置优先从 SQLite 读取，连接自动按新配置重新建立。Broker 地址格式为 `tcp://主机:端口` 或 `ssl://主机:端口`。密码保存在 SQLite 中，新建数据库仅当前用户可读写。对既有数据库、WAL 文件和备份也应限制文件访问。

## 导航与峰谷电配置

「实时监控」展示最新电力读数和今日功率。「用电统计」展示每日用电及近 7 天、近 30 天合计。从侧栏「设置」的子菜单打开 MQTT 或峰谷电配置。

峰谷电配置默认使用杭州低压一户一表居民预设。峰段 08:00–22:00，谷段 22:00–次日 08:00。按自然年合计峰谷用电量累进分档，阈值为 2760 和 4800 kWh，三档峰/谷单价分别为 0.568/0.288、0.618/0.338 和 0.868/0.588 元/kWh。可修改时间、上限及单价，点击保存后生效。多人口优惠、合表和不足一年折算以供电账户规则为准。[国网浙江供电公司政策答复](https://www.yw.gov.cn/art/2023/9/13/art_1229142865_1807076.html)

重启时自动迁移到 SQLite v3，保留采样及 MQTT 配置。每日用电按原电量统计口径显示。峰谷统计使用当前配置的第一档单价估算电费，并显示有效采样覆盖率。年度阶梯档位暂不参与估算。
