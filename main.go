package main

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"embed"
	"encoding/json"
	"fmt"
	"io/fs"
	"log"
	"math/big"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"syscall"
	"time"
	_ "time/tzdata"

	_ "modernc.org/sqlite"
)

//go:embed migrations/001.sql
var schema string

//go:embed migrations/002.sql
var settingsSchema string

//go:embed migrations/003.sql
var tariffSchema string

//go:embed web/dist
var webFiles embed.FS

var version = "dev"

type service struct {
	db     *sql.DB
	topic  string
	zone   *time.Location
	period int64
	tariff tariffConfig
}

func env(name, fallback string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return fallback
}

func formatClientID(host string, err error) string {
	if err != nil || host == "" {
		return "power-monitor"
	}
	return "power-monitor-" + host
}

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	zone, err := time.LoadLocation(env("POWER_TIMEZONE", "Asia/Shanghai"))
	if err != nil {
		return err
	}
	period, err := strconv.ParseInt(env("POWER_PERIOD_SECONDS", "300"), 10, 32)
	if err != nil || period <= 0 {
		return fmt.Errorf("invalid POWER_PERIOD_SECONDS")
	}
	path := env("POWER_DB", "./data/power-monitor.db")
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	file, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return err
	}
	if err := file.Close(); err != nil {
		return err
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return err
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	if _, err := db.Exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;"); err != nil {
		return err
	}
	var version int
	if err := db.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	if version < 0 || version > 3 {
		return fmt.Errorf("unsupported schema version %d", version)
	}
	for _, migration := range []string{schema, settingsSchema, tariffSchema}[version:] {
		tx, err := db.Begin()
		if err != nil {
			return err
		}
		if _, err := tx.Exec(migration); err != nil {
			tx.Rollback()
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
	}
	config := mqttConfig{
		Broker:   os.Getenv("POWER_MQTT_BROKER"),
		Topic:    os.Getenv("POWER_MQTT_TOPIC"),
		ClientID: env("POWER_MQTT_CLIENT_ID", formatClientID(os.Hostname())),
		Username: os.Getenv("POWER_MQTT_USER"),
		Period:   period,
	}
	password := os.Getenv("POWER_MQTT_PASSWORD")
	configPath := filepath.Join(filepath.Dir(path), "config.json")
	saved, err := loadConfig(configPath, db, storedMQTT{config, password})
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	manager := &mqttManager{db: db, zone: zone, ctx: ctx, configPath: configPath, tariff: saved.Tariff}
	manager.start(saved.MQTT.mqttConfig, saved.MQTT.Password)
	defer manager.close()

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/summary", func(w http.ResponseWriter, r *http.Request) { manager.reader().summary(w, r) })
	mux.HandleFunc("GET /api/energy/daily", func(w http.ResponseWriter, r *http.Request) { manager.reader().daily(w, r) })
	mux.HandleFunc("GET /api/energy/months", func(w http.ResponseWriter, r *http.Request) { manager.reader().months(w, r) })
	mux.HandleFunc("GET /api/energy/monthly", func(w http.ResponseWriter, r *http.Request) { manager.reader().monthly(w, r) })
	mux.HandleFunc("GET /api/energy/time-of-use", func(w http.ResponseWriter, r *http.Request) { manager.reader().timeOfUse(w, r) })
	mux.HandleFunc("GET /api/energy/hourly", func(w http.ResponseWriter, r *http.Request) { manager.reader().hourly(w, r) })
	mux.HandleFunc("GET /api/energy/intervals", func(w http.ResponseWriter, r *http.Request) { manager.reader().intervalUsage(w, r) })
	mux.HandleFunc("GET /api/power/today", func(w http.ResponseWriter, r *http.Request) { manager.reader().power(w, r) })
	mux.HandleFunc("GET /api/power/history", func(w http.ResponseWriter, r *http.Request) { manager.reader().power(w, r) })
	mux.HandleFunc("POST /api/settings/mqtt/discover", manager.discover)
	mux.HandleFunc("GET /api/settings/mqtt", manager.settings)
	mux.HandleFunc("PUT /api/settings/mqtt", manager.settings)
	mux.HandleFunc("GET /api/settings/tariff", manager.tariffSettings)
	mux.HandleFunc("PUT /api/settings/tariff", manager.tariffSettings)
	webRoot, err := fs.Sub(webFiles, "web/dist")
	if err != nil {
		return err
	}
	mux.Handle("/", http.FileServer(http.FS(webRoot)))
	server := &http.Server{Addr: env("POWER_LISTEN", ":8080"), Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := server.Shutdown(shutdown); err != nil {
			log.Print(err)
		}
	}()
	log.Printf("HTTP listening on %s", server.Addr)
	if err := server.ListenAndServe(); err != http.ErrServerClosed {
		return err
	}
	return nil
}

type energy struct {
	Total, Today, Yesterday, Period                                          json.Number
	Power, ApparentPower, ReactivePower, Voltage, Current, Frequency, Factor *float64
	Address                                                                  *int64
	TotalStartTime                                                           *string
}

func milliwattHours(n json.Number, factor int64) (*int64, error) {
	if n == "" {
		return nil, nil
	}
	r, ok := new(big.Rat).SetString(n.String())
	if !ok {
		return nil, fmt.Errorf("invalid energy value")
	}
	r.Mul(r, big.NewRat(factor, 1))
	if r.Sign() < 0 {
		r.Sub(r, big.NewRat(1, 2))
	} else {
		r.Add(r, big.NewRat(1, 2))
	}
	rounded := new(big.Int).Quo(r.Num(), r.Denom())
	if !rounded.IsInt64() {
		return nil, fmt.Errorf("energy overflow")
	}
	value := rounded.Int64()
	return &value, nil
}

func (s service) ingest(raw []byte, received time.Time) error {
	var m struct {
		Time    string
		Energy  *energy
		DS18B20 struct {
			ID          *string
			Temperature *float64
		}
		TempUnit string
	}
	if err := json.Unmarshal(raw, &m); err != nil {
		return err
	}
	if m.Energy == nil {
		return fmt.Errorf("missing ENERGY")
	}
	at, err := time.Parse(time.RFC3339, m.Time)
	if err != nil {
		at, err = time.ParseInLocation("2006-01-02T15:04:05", m.Time, s.zone)
	}
	if err != nil {
		return err
	}
	e := m.Energy
	values := make([]*int64, 4)
	for i, n := range []json.Number{e.Total, e.Today, e.Yesterday, e.Period} {
		factor := int64(1000000)
		if i == 3 {
			factor = 1000
		}
		values[i], err = milliwattHours(n, factor)
		if err != nil {
			return err
		}
	}
	temperature := m.DS18B20.Temperature
	if temperature != nil {
		switch m.TempUnit {
		case "C":
		case "F":
			c := (*temperature - 32) * 5 / 9
			temperature = &c
		default:
			temperature = nil
		}
	}
	hash := sha256.Sum256(raw)
	_, err = s.db.Exec(`INSERT INTO telemetry_samples (
 topic,sampled_at_utc,received_at_utc,sample_day,payload_sha256,raw_payload,
 total_energy_mwh,today_energy_mwh,yesterday_energy_mwh,period_energy_mwh,
 power_w,apparent_power_va,reactive_power_var,voltage_v,current_a,frequency_hz,power_factor,
 temperature_c,sensor_id,total_start_time,meter_address)
 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
 ON CONFLICT(topic,sampled_at_utc,payload_sha256) DO NOTHING`,
		s.topic, at.Unix(), received.Unix(), at.In(s.zone).Format(time.DateOnly), hash[:], raw,
		values[0], values[1], values[2], values[3], e.Power, e.ApparentPower, e.ReactivePower, e.Voltage,
		e.Current, e.Frequency, e.Factor, temperature, m.DS18B20.ID, e.TotalStartTime, e.Address)
	return err
}
