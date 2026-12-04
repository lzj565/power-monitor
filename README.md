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
| `POWER_MQTT_BROKER` | 空（推荐启动后在网页中配置） |
| `POWER_MQTT_TOPIC` | 空（推荐启动后在网页中配置） |
| `POWER_MQTT_USER` | 空 |
| `POWER_MQTT_CLIENT_ID` | `power-monitor-<主机名>`（无法获取主机名时为 `power-monitor`） |
| `POWER_DB` | `./data/power-monitor.db` |
| `POWER_TIMEZONE` | `Asia/Shanghai` |
| `POWER_PERIOD_SECONDS` | `300` |
| `POWER_LISTEN` | `:8080` |

开发界面运行 `npm --prefix web run dev`，Vite 会把 API 请求代理到本地 8080。运行 `go test ./...` 检查采集和统计。

## 单文件二进制构建（可选）

前端产物会通过 `//go:embed web/dist` 内嵌进 Go 二进制，无需单独托管静态文件。如需本地自行交叉编译 Linux 单文件二进制并配合 [deploy.sh](deploy.sh) / [power-monitor.env.example](power-monitor.env.example) 部署：

```sh
npm --prefix web ci
npm --prefix web run build
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o power-monitor .
```

## Docker 部署（Alpine）

推送 `v` 开头的 tag（或在 GitHub Actions 手动触发 `Release`）会自动构建 `linux/amd64` 与 `linux/arm64` 多架构 Alpine 镜像并推送到 `ghcr.io/lzj565/power-monitor`。仓库提供 [Dockerfile](Dockerfile) 与 [docker-compose.yaml](docker-compose.yaml)。

首次安装时，在项目目录创建数据目录并将它交给镜像使用的 UID/GID `1000:1000`：

```sh
mkdir -p data
sudo chown 1000:1000 data
sudo chmod 750 data
docker compose pull
docker compose up -d
```

默认宿主机目录为 `./data`。如需自定义，在同目录的 `.env` 中设置 `POWER_DATA_DIR=/srv/power-monitor/data`。首次安装时请将上面命令中的 `data` 替换为该路径，并对该目录设置相同的属主和权限。挂载源目录相对于 `docker-compose.yaml` 所在目录解析。

如需本地从源码构建镜像，可在 `docker-compose.yaml` 中取消注释 `build` 后执行 `docker compose up -d --build`。

SQLite 数据库和 `config.json` 都存放在 `data/`，该目录由 Compose 直接挂载到容器的 `/data`。重建或升级容器时设置和采样数据会保留。请备份整个 `data/` 目录。

更新已有的 bind mount 部署时，在项目目录执行以下命令即可，无需重复初始化数据目录的属主和权限：

```sh
docker compose pull
docker compose up -d
```

从旧版 Compose 命名卷迁移时，先在项目目录执行以下命令。它会先停止容器，并在发现 `data/` 已有任何文件时中止，避免覆盖现有内容。复制只读挂载旧卷，原卷会保留。

默认目标目录是 `./data`。如果配置了 `POWER_DATA_DIR`，请在下面命令中将 `data` 和 `"$PWD/data"` 替换为相应的宿主机路径。

```sh
docker compose down
mkdir -p data
sudo chown 1000:1000 data
sudo chmod 750 data
docker volume ls --format '{{.Name}}' --filter name=power-monitor-data
```

将上一步查到的旧卷名填入下方命令；默认 Compose 项目名下通常是 `power-monitor_power-monitor-data`。

```sh
docker run --rm \
  -v power-monitor_power-monitor-data:/from:ro \
  -v "$PWD/data":/to \
  alpine sh -c 'test -z "$(find /to -mindepth 1 -print -quit)" && cp -a /from/. /to/'
docker compose up -d
```

打开 http://localhost:8080，在侧栏「设置 → MQTT」中填写 Broker、设备 Topic 和所需的连接凭据。Broker 地址填写 `10.0.0.6:1883` 这样的主机地址和端口，不需要协议前缀。镜像里的 MQTT 连接参数默认为空，请在运行后通过设置页配置。镜像构建只接收所需源码和依赖清单，本地环境文件及数据库留在运行环境中。

Compose 默认只在宿主机的 `127.0.0.1:8080` 发布端口。同目录 `.env` 可设置 `POWER_PORT`，或用 `POWER_BIND` 指定受信任的监听地址。设置接口可直接修改 MQTT 连接参数，远程访问可通过 SSH 隧道或带认证的反向代理。

私有 GHCR 镜像需要在服务器上先登录 `ghcr.io`，使用有镜像读取权限的凭据，然后执行上述 Compose 命令。

在 MQTT 设置页点击「发现设备主题」，服务会监听 Tasmota 常见的 `tele/+/SENSOR` 主题 30 秒，并列出收到电量上报的设备。选择主题后保存配置即可开始采集。如果设备没有在监听期间上报，仍可手动填写主题。Tasmota 默认格式为 `tele/<设备 Topic>/SENSOR`，可在设备控制台输入 `Topic` 查看设备名；自定义了 `FullTopic` 时请使用实际发布的主题。

- **持久化目录**：`${POWER_DATA_DIR:-./data}:/data` 挂载整个数据目录，其中包含 SQLite 数据库及 MQTT、峰谷电配置文件 `config.json`。切勿只挂载单个数据库文件。若容器提示无写权限，请按 Docker 主机上该镜像运行用户的 UID/GID 为数据目录配置写入权限。
- **同机 MQTT Broker**：若 Broker 运行在宿主机 `127.0.0.1:1883`，容器无法通过自身的 `127.0.0.1` 访问它。网页端请填写宿主机局域网 IP 和端口，例如 `10.0.0.6:1883`。

## 在网页中修改 MQTT

从侧栏打开「设置」，即可读取和保存配置。任何能访问服务的客户端都可修改设置。

设置页保存的 MQTT 和峰谷电配置会写入 `data/config.json`，重启和容器更新后自动读取。MQTT 密码保存在此文件中，请限制数据目录及其备份的访问权限。

## 导航与峰谷电配置

「实时监控」展示最新电力读数和近 6h、近 12h、近 24h的功率趋势。「用电统计」展示每日用电及近 7 天、近 30 天合计。从侧栏「设置」的子菜单打开 MQTT 或峰谷电配置。

峰谷电配置默认使用杭州低压一户一表居民预设。峰段 08:00–22:00，谷段 22:00–次日 08:00。按自然年合计峰谷用电量累进分档，阈值为 2760 和 4800 kWh，三档峰/谷单价分别为 0.568/0.288、0.618/0.338 和 0.868/0.588 元/kWh。可修改时间、上限及单价，点击保存后生效。多人口优惠、合表和不足一年折算以供电账户规则为准。[国网浙江供电公司政策答复](https://www.yw.gov.cn/art/2023/9/13/art_1229142865_1807076.html)

重启时自动迁移到 SQLite v3，保留采样及 MQTT 配置。每日用电按原电量统计口径显示。峰谷统计使用当前配置的第一档单价估算电费，并显示有效采样覆盖率。年度阶梯档位暂不参与估算。
