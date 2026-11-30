package main

import (
	"database/sql"
	"fmt"
	"math"
	"path/filepath"
	"testing"
	"time"
)

func TestHourlyEnergy(t *testing.T) {
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "hourly.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(schema); err != nil {
		t.Fatal(err)
	}
	s := service{db, "meter", time.FixedZone("UTC+8", 8*3600), 300}
	now := time.Date(2026, 11, 30, 2, 5, 0, 0, s.zone)
	for _, sample := range []struct {
		at    string
		total int
	}{
		{"2026-11-23T23:55:00", 0}, {"2026-11-24T00:05:00", 2},
		{"2026-11-29T23:55:00", 10}, {"2026-11-30T00:05:00", 12},
		{"2026-11-30T00:05:00", 14}, {"2026-11-30T00:10:00", 0},
		{"2026-11-30T00:15:00", 0}, {"2026-11-30T01:55:00", 10},
		{"2026-11-30T02:05:00", 12}, {"2026-11-30T02:10:00", 99},
	} {
		payload := fmt.Sprintf(`{"Time":"%s","ENERGY":{"Total":%d}}`, sample.at, sample.total)
		if err := s.ingest([]byte(payload), now); err != nil {
			t.Fatal(err)
		}
	}
	days, err := s.readHourly(t.Context(), now)
	if err != nil {
		t.Fatal(err)
	}
	if len(days) != 7 || days[0].Date != "2026-11-24" || days[6].Date != "2026-11-30" {
		t.Fatalf("unexpected date range: %+v", days)
	}
	for _, tc := range []struct {
		day, hour        int
		energy, coverage float64
	}{
		{0, 0, 1, 5.0 / 60}, {5, 23, 2, 5.0 / 60},
		{6, 0, 2, 10.0 / 60}, {6, 1, 1, 5.0 / 60}, {6, 2, 1, 1},
	} {
		got := days[tc.day].Hours[tc.hour]
		if got.Status != "available" || got.Energy == nil || got.Coverage == nil ||
			math.Abs(*got.Energy-tc.energy) > 1e-9 || math.Abs(*got.Coverage-tc.coverage) > 1e-9 {
			t.Fatalf("unexpected hour %s %02d: %+v", days[tc.day].Date, tc.hour, got)
		}
	}
	if got := days[6].Hours[3]; got.Status != "future" || got.Energy != nil || got.Coverage != nil {
		t.Fatalf("unexpected future hour: %+v", got)
	}
	if got := days[4].Hours[0]; got.Status != "missing" || got.Energy != nil || got.Coverage != nil {
		t.Fatalf("unexpected missing hour: %+v", got)
	}
	earlier, err := s.readHourly(t.Context(), now.Add(-time.Hour-time.Minute*50))
	if err != nil {
		t.Fatal(err)
	}
	if got := earlier[6].Hours[0]; got.Coverage == nil || math.Abs(*got.Coverage-10.0/15) > 1e-9 {
		t.Fatalf("unexpected partial zero-interval coverage: %+v", got)
	}
	if _, err := db.Exec("UPDATE telemetry_samples SET total_energy_mwh=0"); err != nil {
		t.Fatal(err)
	}
	zero, err := s.readHourly(t.Context(), now)
	if err != nil {
		t.Fatal(err)
	}
	if got := zero[6].Hours[2]; got.Status != "available" || got.Energy == nil || *got.Energy != 0 {
		t.Fatalf("unexpected zero hour: %+v", got)
	}
}
