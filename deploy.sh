#!/usr/bin/env bash
set -euo pipefail

repo="lzj565/power-monitor"
service="power-monitor"
base="/opt/power-monitor"
release_dir="$base/releases"
binary="$base/current"
unit="/etc/systemd/system/$service.service"
env_file="/etc/$service"

usage() {
  cat <<'EOF'
用法：sudo ./deploy.sh <install|update|uninstall|status|logs> [版本]

首次安装可指定监听端口：sudo POWER_LISTEN=:8090 ./deploy.sh install
更新指定版本：sudo ./deploy.sh update v1.2.3
查看服务日志：sudo ./deploy.sh logs
卸载程序和服务：sudo ./deploy.sh uninstall

首次安装后可编辑 /etc/power-monitor 设置 POWER_LISTEN、
POWER_MQTT_BROKER、POWER_MQTT_TOPIC、POWER_MQTT_USER、POWER_MQTT_PASSWORD、
POWER_MQTT_CLIENT_ID、POWER_TIMEZONE、POWER_PERIOD_SECONDS，然后执行 systemctl restart power-monitor。
数据库保存在 /var/lib/power-monitor，卸载时会保留。
EOF
}

require_root() {
  if [[ "$(id -u)" != 0 ]]; then
    echo "请使用 sudo 运行此命令" >&2
    exit 1
  fi
}

asset_arch() {
  case "$(uname -m)" in
    x86_64|amd64) echo amd64 ;;
    aarch64|arm64) echo arm64 ;;
    *) echo "不支持的服务器架构：$(uname -m)" >&2; exit 1 ;;
  esac
}

download_binary() {
  local version="$1" arch="$2" url tmp
  if [[ "$version" == latest ]]; then
    url="https://github.com/$repo/releases/latest/download/power-monitor-linux-$arch"
  else
    url="https://github.com/$repo/releases/download/$version/power-monitor-linux-$arch"
  fi
  tmp="$(mktemp)"
  if ! curl --fail --location --silent --show-error "$url" --output "$tmp"; then
    rm -f "$tmp"
    echo "下载失败。请确认 GitHub Release $version 已发布且包含 linux-$arch。" >&2
    exit 1
  fi
  chmod 0755 "$tmp"
  echo "$tmp"
}

install_unit() {
  cat > "$unit" <<'EOF'
[Unit]
Description=Power Monitor
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=power-monitor
Group=power-monitor
EnvironmentFile=/etc/power-monitor
Environment=POWER_DB=/var/lib/power-monitor/power-monitor.db
WorkingDirectory=/var/lib/power-monitor
ExecStart=/opt/power-monitor/current
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/power-monitor

[Install]
WantedBy=multi-user.target
EOF
}

install_or_update() {
  local action="$1" version="$2" arch tmp target
  require_root
  arch="$(asset_arch)"
  tmp="$(download_binary "$version" "$arch")"
  target="$release_dir/$version"
  install -d -m 0755 "$release_dir"
  install -m 0755 "$tmp" "$target"
  rm -f "$tmp"

  if ! id power-monitor >/dev/null 2>&1; then
    useradd --system --home-dir /var/lib/power-monitor --no-create-home --shell /usr/sbin/nologin power-monitor
  fi
  install -d -o power-monitor -g power-monitor -m 0750 /var/lib/power-monitor
  if [[ ! -f "$env_file" ]]; then
    install -d -m 0755 /etc
    cat > "$env_file" <<EOF
# power-monitor 环境配置（修改后执行 sudo systemctl restart power-monitor 生效）
# MQTT 参数默认留空，推荐启动后直接在网页「设置 -> MQTT」中配置；如需预设可取消注释：
POWER_LISTEN=${POWER_LISTEN:-:8080}
POWER_TIMEZONE=Asia/Shanghai
POWER_PERIOD_SECONDS=300
# POWER_MQTT_BROKER=tcp://192.168.1.10:1883
# POWER_MQTT_TOPIC=tele/tasmota_xxxxxx/SENSOR
# POWER_MQTT_USER=
# POWER_MQTT_PASSWORD=
# 默认自动使用 power-monitor-<主机名>，通常无需显式配置；如需固定可取消注释：
# POWER_MQTT_CLIENT_ID=power-monitor-home
EOF
    chmod 0600 "$env_file"
  fi

  ln -sfn "$target" "$base/current.new"
  mv -Tf "$base/current.new" "$base/current"
  install_unit
  systemctl daemon-reload
  systemctl enable "$service"
  systemctl restart "$service"
  echo "$service 已安装/更新至 $version。配置文件：$env_file"
  systemctl --no-pager --full status "$service" || true
}

action="${1:-}"
case "$action" in
  install|update)
    install_or_update "$action" "${2:-latest}"
    ;;
  status)
    systemctl --no-pager --full status "$service"
    ;;
  logs)
    journalctl -u "$service" -n 100 --no-pager
    ;;
  uninstall)
    require_root
    systemctl disable --now "$service" 2>/dev/null || true
    rm -f "$unit"
    rm -rf "$base"
    systemctl daemon-reload
    echo "服务和程序已卸载。配置 $env_file 与数据库 /var/lib/power-monitor 均已保留。"
    ;;
  *)
    usage
    exit 2
    ;;
esac
