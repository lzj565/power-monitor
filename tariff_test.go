package main

import (
	"database/sql"
	"encoding/json"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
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
	configPath := filepath.Join(filepath.Dir(path), "config.json")
	defaults := storedMQTT{mqttConfig: mqttConfig{ClientID: "test", Period: 300}}
	m := mqttManager{db: db, configPath: configPath, config: defaults.mqttConfig, tariff: hangzhouTariff()}
	request := func(method string, c *tariffConfig, status int) tariffConfig {
		t.Helper()
		raw, _ := json.Marshal(c)
		req := httptest.NewRequest(method, "/api/settings/tariff", strings.NewReader(string(raw)))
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
	c := request("GET", nil, 200)
	if c.PeakStart != "08:00" || c.PeakEnd != "22:00" || c.AnnualLimits[0] != 2760 || *c.ValleyPrices[2] != .588 {
		t.Fatalf("bad preset: %+v", c)
	}
	c.PeakStart, c.PeakEnd = "22:00", "08:00"
	request("PUT", &c, 200)
	bad := c
	bad.PeakEnd = "24:00"
	request("PUT", &bad, 400)
	bad = c
	bad.AnnualLimits = []float64{4800, 2760}
	request("PUT", &bad, 400)
	bad = c
	bad.PeakPrices = []*float64{price(-.1), price(.2), price(.3)}
	request("PUT", &bad, 400)
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	db, err = sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	loaded, err := loadConfig(configPath, db, defaults)
	if err != nil {
		t.Fatal(err)
	}
	m.tariff = loaded.Tariff
	m.db = db
	if saved := request("GET", nil, 200); saved.PeakStart != "22:00" || saved.PeakEnd != "08:00" {
		t.Fatalf("bad saved config: %+v", saved)
	}
	var count int
	if err = db.QueryRow("SELECT count(*) FROM telemetry_samples").Scan(&count); err != nil || count != 1 {
		t.Fatalf("migration changed telemetry: %d %v", count, err)
	}
}

func TestPeakWindowBoundaries(t *testing.T) {
	for _, tc := range []struct {
		start, end, clock string
		peak              bool
	}{
		{"08:00", "22:00", "07:59", false},
		{"08:00", "22:00", "08:00", true},
		{"08:00", "22:00", "22:00", false},
		{"22:00", "08:00", "22:00", true},
		{"22:00", "08:00", "00:00", true},
		{"22:00", "08:00", "08:00", false},
	} {
		config := tariffConfig{PeakStart: tc.start, PeakEnd: tc.end}
		clock, err := time.Parse("15:04", tc.clock)
		if err != nil {
			t.Fatal(err)
		}
		if got := config.peakWindow().contains(clock); got != tc.peak {
			t.Errorf("%s–%s at %s: peak = %t, want %t", tc.start, tc.end, tc.clock, got, tc.peak)
		}
	}
}

func TestSummaryTariffWithoutSamples(t *testing.T) {
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "power.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(schema + settingsSchema + tariffSchema); err != nil {
		t.Fatal(err)
	}
	s := service{db, "meter", time.FixedZone("UTC+8", 8*3600), 300, hangzhouTariff()}
	for _, invalid := range []bool{false, true} {
		if invalid {
			s.tariff.PeakStart = "bad"
		}
		recorder := httptest.NewRecorder()
		s.summary(recorder, httptest.NewRequest("GET", "/api/summary", nil))
		var result struct {
			Status       string
			TariffPeriod *string
		}
		if err := json.Unmarshal(recorder.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		if recorder.Code != 200 || result.Status != "empty" || (result.TariffPeriod == nil) != invalid {
			t.Fatalf("unexpected summary: %d %s", recorder.Code, recorder.Body)
		}
		if result.TariffPeriod != nil && *result.TariffPeriod != "peak" && *result.TariffPeriod != "valley" {
			t.Fatalf("unexpected tariff period: %s", *result.TariffPeriod)
		}
	}
}
