# syntax=docker/dockerfile:1

FROM --platform=$BUILDPLATFORM node:22-alpine AS web-builder
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
  npm ci --prefer-offline
COPY web/ ./
RUN npm run build

FROM --platform=$BUILDPLATFORM golang:1.24-alpine AS go-builder
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
COPY migrations ./migrations
COPY --from=web-builder /src/web/dist ./web/dist
ARG VERSION=dev
ARG TARGETOS=linux
ARG TARGETARCH
RUN --mount=type=cache,target=/root/.cache/go-build \
  CGO_ENABLED=0 GOOS=${TARGETOS} GOARCH=${TARGETARCH} \
  go build -trimpath -ldflags="-s -w -X main.version=${VERSION}" -o /out/power-monitor .

FROM alpine:3.21
RUN apk add --no-cache ca-certificates \
  && addgroup -S -g 1000 power-monitor \
  && adduser -S -u 1000 -G power-monitor -H -D power-monitor \
  && mkdir -p /data \
  && chown 1000:1000 /data

COPY --from=go-builder /out/power-monitor /usr/local/bin/power-monitor

ENV POWER_DB=/data/power-monitor.db \
    POWER_LISTEN=:8080 \
    POWER_TIMEZONE=Asia/Shanghai \
    POWER_PERIOD_SECONDS=300

WORKDIR /data
USER power-monitor
VOLUME ["/data"]
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD sh -c 'wget -qO- "http://127.0.0.1:${POWER_LISTEN##*:}/api/summary" >/dev/null || exit 1'

ENTRYPOINT ["/usr/local/bin/power-monitor"]
