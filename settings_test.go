package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http/httptest"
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
	m := &mqttManager{db: db, zone: time.UTC, ctx: ctx}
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
	request("PUT", update, 200)
	var password string
	readPassword := func(want string) {
		t.Helper()
		if err := db.QueryRow("SELECT password FROM mqtt_settings WHERE id=1").Scan(&password); err != nil || password != want {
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
