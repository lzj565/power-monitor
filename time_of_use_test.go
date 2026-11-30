package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"math"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"
)

func TestTimeOfUse(t *testing.T) {
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "power.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(schema + settingsSchema + tariffSchema); err != nil {
		t.Fatal(err)
	}
	s := service{db, "test", time.FixedZone("UTC+8", 8*3600), 300, hangzhouTariff()}
	now := time.Date(2026, 11, 30, 8, 10, 0, 0, s.zone)
	for _, sample := range []struct {
		at    string
		total int
	}{
		{"2026-11-28T23:55:00", 0},
		{"2026-11-29T00:05:00", 2},
		{"2026-11-29T23:55:00", 10},
		{"2026-11-30T00:05:00", 12},
		{"2026-11-30T00:10:00", 0},
		{"2026-11-30T00:15:00", 0},
		{"2026-11-30T07:55:00", 10},
		{"2026-11-30T08:05:00", 14},
		{"2026-11-30T08:05:00", 12},
		{"2026-11-30T08:15:00", 50},
	} {
		event := fmt.Sprintf(`{"Time":"%s","ENERGY":{"Total":%d}}`, sample.at, sample.total)
		if err := s.ingest([]byte(event), now); err != nil {
			t.Fatal(err)
		}
	}
	assertValue := func(label string, got *float64, want float64) {
		t.Helper()
		if got == nil || math.Abs(*got-want) > 1e-9 {
			t.Fatalf("%s: got %v, want %g", label, got, want)
		}
	}
	result, err := s.readTimeOfUse(t.Context(), now, 2)
	if err != nil {
		t.Fatal(err)
	}
	assertValue("first day valley", result.Days[0].ValleyKwh, 2)
	assertValue("first day peak", result.Days[0].PeakKwh, 0)
	assertValue("today valley", result.Days[1].ValleyKwh, 2)
	assertValue("today peak", result.Days[1].PeakKwh, 1)
	assertValue("total cost", result.Total.TotalCost, 4*.288+.568)
	if want := 1200.0 / (8*3600 + 10*60); math.Abs(result.Days[1].Coverage-want) > 1e-9 {
		t.Fatalf("today coverage = %g, want %g", result.Days[1].Coverage, want)
	}
	if err := json.Unmarshal([]byte(`{"peakStart":"22:00","peakEnd":"08:00","annualLimits":[1,2],"peakPrices":[1,2,3],"valleyPrices":[0.5,1,2]}`), &s.tariff); err != nil {
		t.Fatal(err)
	}
	result, err = s.readTimeOfUse(t.Context(), now, 7)
	if err != nil {
		t.Fatal(err)
	}
	assertValue("custom peak", result.Total.PeakKwh, 5)
	assertValue("custom valley", result.Total.ValleyKwh, 1)
	assertValue("custom cost", result.Total.TotalCost, 5.5)
	if before := result.Days[0]; before.PeakKwh != nil || before.TotalCost != nil || before.Coverage != 0 {
		t.Fatalf("unexpected data: %+v", before)
	}
	for _, tc := range []struct {
		query        string
		status, days int
	}{{"", 200, 7}, {"?days=30", 200, 30}, {"?days=14", 400, 0}} {
		recorder := httptest.NewRecorder()
		s.timeOfUse(recorder, httptest.NewRequest("GET", "/api/energy/time-of-use"+tc.query, nil))
		if recorder.Code != tc.status {
			t.Fatalf("%q: got status %d, want %d", tc.query, recorder.Code, tc.status)
		}
		if tc.days != 0 {
			var response timeOfUseReading
			if err := json.Unmarshal(recorder.Body.Bytes(), &response); err != nil || len(response.Days) != tc.days {
				t.Fatalf("%q: expected %d days, got %s (%v)", tc.query, tc.days, recorder.Body, err)
			}
		}
	}

}
