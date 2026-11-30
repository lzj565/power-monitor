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
	s := service{db, "meter", time.FixedZone("UTC+8", 8*3600), 300, hangzhouTariff()}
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

func TestIntervalsAcrossClockChange(t *testing.T) {
	zone, err := time.LoadLocation("America/New_York")
	if err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "intervals.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(schema); err != nil {
		t.Fatal(err)
	}
	s := service{db: db, zone: zone, topic: "meter", period: 300}
	now := time.Date(2025, 11, 2, 7, 10, 0, 0, time.UTC)
	first := now.Add(-24 * time.Hour)
	for i := 0; i <= 288; i++ {
		if i == 2 {
			continue
		}
		at := first.Add(time.Duration(i) * 5 * time.Minute)
		// The first two readings record a true zero.
		total := max(0, i-1)
		if err := s.ingest([]byte(fmt.Sprintf(`{"Time":%q,"ENERGY":{"Total":%d}}`, at.Format(time.RFC3339), total)), now); err != nil {
			t.Fatal(err)
		}
	}
	points, err := s.readIntervals(t.Context(), now, 30*time.Minute, 48)
	if err != nil {
		t.Fatal(err)
	}
	if len(points) != 49 || !points[0].Start.Equal(first) || !points[48].End.Equal(now) || !points[48].InProgress {
		t.Fatal("incorrect window")
	}
	var energy float64
	repeated := 0
	for _, p := range points {
		if p.Start.Format("01-02 15:04") == "11-02 01:00" {
			repeated++
		}
		if p.Energy != nil {
			energy += *p.Energy
		}
	}
	if repeated != 2 || math.Abs(energy-287) > 1e-8 {
		t.Fatalf("repeated hours=%d energy=%g", repeated, energy)
	}
}

func TestIntervalsDistinguishZeroAndMissing(t *testing.T) {
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "zero.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(schema); err != nil {
		t.Fatal(err)
	}
	s := service{db: db, zone: time.UTC, topic: "meter", period: 300}
	now := time.Date(2025, 12, 2, 0, 10, 0, 0, time.UTC)
	for _, at := range []time.Time{now.Add(-5 * time.Minute), now} {
		if err := s.ingest([]byte(fmt.Sprintf(`{"Time":%q,"ENERGY":{"Total":42}}`, at.Format(time.RFC3339))), now); err != nil {
			t.Fatal(err)
		}
	}
	points, err := s.readIntervals(t.Context(), now, time.Hour, 72)
	if err != nil {
		t.Fatal(err)
	}
	last := points[len(points)-1]
	if len(points) != 73 || points[0].Energy != nil || last.Energy == nil || *last.Energy != 0 || last.Coverage != 0.5 {
		t.Fatalf("unexpected intervals: %d, %+v", len(points), last)
	}
}
