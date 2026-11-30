package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestFormatClientID(t *testing.T) {
	if got := formatClientID("nas", nil); got != "power-monitor-nas" {
		t.Fatalf("got %q, want power-monitor-nas", got)
	}
	if got := formatClientID("", nil); got != "power-monitor" {
		t.Fatalf("got %q, want power-monitor", got)
	}
	if got := formatClientID("ignored", errors.New("boom")); got != "power-monitor" {
		t.Fatalf("got %q, want power-monitor", got)
	}
}

func TestMQTTSettingsAndPassword(t *testing.T) {
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "power.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(schema + settingsSchema); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	m := &mqttManager{db: db, zone: time.UTC, ctx: ctx, configPath: filepath.Join(t.TempDir(), "config.json"), tariff: hangzhouTariff()}
	initial := mqttConfig{"tcp://localhost:1883", "tele/old/SENSOR", "monitor", "operator", 300}
	m.start(initial, "mqtt-private")
	defer m.close()
	request := func(method, body string, status int) string {
		t.Helper()
		r := httptest.NewRequest(method, "/api/settings/mqtt", strings.NewReader(body))
		w := httptest.NewRecorder()
		m.settings(w, r)
		if w.Code != status {
			t.Fatalf("status %d, want %d: %s", w.Code, status, w.Body)
		}
		if strings.Contains(w.Body.String(), "mqtt-private") {
			t.Fatal("MQTT password disclosed")
		}
		return w.Body.String()
	}
	if !strings.Contains(request("GET", "", 200), `"hasPassword":true`) {
		t.Fatal("missing password indicator")
	}
	request("PUT", `{"broker":"invalid"}`, 400)
	if m.reader().topic != initial.Topic {
		t.Fatal("invalid update changed active topic")
	}
	update := `{"broker":"tcp://localhost:1884","topic":"tele/new/SENSOR","clientId":"monitor","username":"","periodSeconds":15}`
	request("PUT", update, 400)
	update = strings.ReplaceAll(strings.ReplaceAll(update, "tcp://localhost:1884", "localhost:1883"), `"username":""`, `"username":"operator"`)
	request("PUT", update, 200)

	readPassword := func(want string) {
		t.Helper()
		saved, err := loadConfig(m.configPath, db, storedMQTT{})
		if err != nil || saved.MQTT.Password != want {
			t.Fatalf("unexpected saved password: %v", err)
		}
	}
	readPassword("mqtt-private")
	if m.reader().topic != "tele/new/SENSOR" || m.reader().period != 15 {
		t.Fatal("saved settings not active")
	}
	body := request("PUT", strings.TrimSuffix(update, "}")+`,"clearPassword":true}`, 200)
	var result struct{ HasPassword bool }
	if err := json.Unmarshal([]byte(body), &result); err != nil || result.HasPassword {
		t.Fatal("expected cleared password")
	}
	readPassword("")
}

func TestMQTTUnconfiguredState(t *testing.T) {
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "power.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(schema + settingsSchema); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	m := &mqttManager{db: db, zone: time.UTC, ctx: ctx}
	m.start(mqttConfig{ClientID: "power-monitor", Period: 300}, "")
	defer m.close()

	r := httptest.NewRequest("GET", "/api/settings/mqtt", nil)
	w := httptest.NewRecorder()
	m.settings(w, r)
	if w.Code != 200 {
		t.Fatalf("status %d, want 200: %s", w.Code, w.Body)
	}
	if !strings.Contains(w.Body.String(), `"status":"unconfigured"`) {
		t.Fatalf("expected unconfigured status, got %s", w.Body.String())
	}
}

func TestDiscoveryRequiresNewCredentialsWhenIdentityChanges(t *testing.T) {
	m := mqttManager{config: mqttConfig{Broker: "tcp://localhost:1883", Username: "original"}, password: "saved-secret"}
	for _, body := range []string{
		`{"broker":"tcp://localhost:1884","username":"original"}`,
		`{"broker":"tcp://localhost:1883","username":"other"}`,
	} {
		r := httptest.NewRequest("POST", "/api/settings/mqtt/discover", strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		m.discover(w, r)
		if w.Code != 400 || strings.Contains(w.Body.String(), m.password) {
			t.Fatalf("unexpected response: %d", w.Code)
		}
	}
}

func TestConfigMigrationAndRestart(t *testing.T) {
	dir := t.TempDir()
	db, err := sql.Open("sqlite", filepath.Join(dir, "power.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(schema + settingsSchema + tariffSchema); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("INSERT INTO mqtt_settings VALUES(1,'localhost:1883','meter','old','operator','fixture',30)"); err != nil {
		t.Fatal(err)
	}
	tariff := hangzhouTariff()
	tariff.PeakStart = "07:15"
	raw, _ := json.Marshal(tariff)
	if _, err := db.Exec("INSERT INTO tariff_settings VALUES(1,?)", string(raw)); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "config.json")
	config, err := loadConfig(path, db, storedMQTT{})
	if err != nil || config.MQTT.Broker != "tcp://localhost:1883" || config.MQTT.Password != "fixture" || config.Tariff.PeakStart != "07:15" {
		t.Fatalf("migration failed: %v", err)
	}
	info, err := os.Stat(path)
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatal("unexpected config permissions")
	}
	config.MQTT.Topic = "new"
	config.Tariff.PeakEnd = "21:00"
	if err := saveConfig(path, config); err != nil {
		t.Fatal(err)
	}
	restored, err := loadConfig(path, db, storedMQTT{})
	if err != nil || restored.MQTT.Topic != "new" || restored.Tariff.PeakEnd != "21:00" {
		t.Fatalf("restart ignored file: %v", err)
	}
}
