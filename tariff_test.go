package main

import (
	"database/sql"
	"encoding/json"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

func TestTariffSettingsPersistenceAndValidation(t *testing.T) {
	path := filepath.Join(t.TempDir(), "power.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { db.Close() }()
	if _, err = db.Exec(schema + settingsSchema +
		`INSERT INTO telemetry_samples(topic,sampled_at_utc,received_at_utc,sample_day,payload_sha256,raw_payload) VALUES ('meter',1,1,'1970-01-01',x'00',x'00');` +
		tariffSchema); err != nil {
		t.Fatal(err)
	}
	m := mqttManager{db: db, token: "secret"}
	request := func(method, token string, c *tariffConfig, status int) tariffConfig {
		t.Helper()
		raw, _ := json.Marshal(c)
		req := httptest.NewRequest(method, "/api/settings/tariff", strings.NewReader(string(raw)))
		req.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		m.tariffSettings(w, req)
		if w.Code != status {
			t.Fatalf("got %d, want %d: %s", w.Code, status, w.Body)
		}
		var result struct{ Config tariffConfig }
		if status == 200 {
			if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
		}
		return result.Config
	}
	request("GET", "wrong", nil, 401)
	c := request("GET", "secret", nil, 200)
	if c.PeakStart != "08:00" || c.PeakEnd != "22:00" || c.AnnualLimits[0] != 2760 || *c.ValleyPrices[2] != .588 {
		t.Fatalf("bad preset: %+v", c)
	}
	c.PeakStart, c.PeakEnd = "22:00", "08:00"
	request("PUT", "secret", &c, 200)
	bad := c
	bad.PeakEnd = "24:00"
	request("PUT", "secret", &bad, 400)
	bad = c
	bad.AnnualLimits = []float64{4800, 2760}
	request("PUT", "secret", &bad, 400)
	bad = c
	bad.PeakPrices = []*float64{price(-.1), price(.2), price(.3)}
	request("PUT", "secret", &bad, 400)
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	db, err = sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	m.db = db
	if saved := request("GET", "secret", nil, 200); saved.PeakStart != "22:00" || saved.PeakEnd != "08:00" {
		t.Fatalf("bad saved config: %+v", saved)
	}
	var count int
	if err = db.QueryRow("SELECT count(*) FROM telemetry_samples").Scan(&count); err != nil || count != 1 {
		t.Fatalf("migration changed telemetry: %d %v", count, err)
	}
}
