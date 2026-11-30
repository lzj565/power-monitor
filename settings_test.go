package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestMQTTSettingsAuthAndPassword(t *testing.T) {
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
	m := &mqttManager{db: db, zone: time.UTC, token: "secret", ctx: ctx}
	initial := mqttConfig{"tcp://localhost:1883", "tele/old/SENSOR", "monitor", "operator", 300}
	m.start(initial, "mqtt-private")
	defer m.close()
	request := func(method, token, body string, status int) string {
		t.Helper()
		r := httptest.NewRequest(method, "/api/settings/mqtt", strings.NewReader(body))
		if token != "" {
			r.Header.Set("Authorization", "Bearer "+token)
		}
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
	request("GET", "", "", 401)
	request("GET", "wrong", "", 401)
	if !strings.Contains(request("GET", "secret", "", 200), `"hasPassword":true`) {
		t.Fatal("missing password indicator")
	}
	request("PUT", "secret", `{"broker":"invalid"}`, 400)
	if m.reader().topic != initial.Topic {
		t.Fatal("invalid update changed active topic")
	}
	update := `{"broker":"tcp://localhost:1884","topic":"tele/new/SENSOR","clientId":"monitor","username":"","periodSeconds":15}`
	request("PUT", "secret", update, 200)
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
	body := request("PUT", "secret", strings.TrimSuffix(update, "}")+`,"clearPassword":true}`, 200)
	var result struct{ HasPassword bool }
	if err := json.Unmarshal([]byte(body), &result); err != nil || result.HasPassword {
		t.Fatal("expected cleared password")
	}
	readPassword("")
	m.token = ""
	request("GET", "secret", "", 503)
}
