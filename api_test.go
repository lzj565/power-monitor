package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"testing"
	"time"
)

func TestTelemetryHistory(t *testing.T) {
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "power.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec(schema); err != nil {
		t.Fatal(err)
	}
	zone := time.FixedZone("UTC+8", 8*3600)
	s := service{db, "test", zone, 300, hangzhouTariff()}
	now := time.Now().In(zone)
	today := now.Format(time.DateOnly)
	yesterday := now.AddDate(0, 0, -1).Format(time.DateOnly)
	old := now.AddDate(0, 0, -2).Format(time.DateOnly)
	events := []string{
		fmt.Sprintf(`{"Time":"%sT00:20:00","ENERGY":{"Total":5033.966,"Today":3.223,"Yesterday":3.198,"Power":187},"DS18B20":{"Temperature":33.9},"TempUnit":"C"}`, today),
		fmt.Sprintf(`{"Time":"%sT00:00:00","ENERGY":{"Today":0,"Power":0}}`, today),
		fmt.Sprintf(`{"Time":"%sT23:50:00","ENERGY":{"Today":2.1}}`, yesterday),
		fmt.Sprintf(`{"Time":"%sT23:50:00","ENERGY":{"Today":0}}`, old),
	}
	for _, event := range append(events, events[0]) {
		if err := s.ingest([]byte(event), now); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.ingest([]byte(`{"Time":"invalid"}`), now); err == nil {
		t.Fatal("accepted invalid sample")
	}
	var count int
	if err := db.QueryRow("SELECT count(*) FROM telemetry_samples").Scan(&count); err != nil || count != 4 {
		t.Fatalf("count %d: %v", count, err)
	}
	request := httptest.NewRequest("GET", "/api/energy/daily?days=7", nil)
	recorder := httptest.NewRecorder()
	s.daily(recorder, request)
	var history struct{ Days []dayReading }
	if err := json.Unmarshal(recorder.Body.Bytes(), &history); err != nil || len(history.Days) != 7 {
		t.Fatalf("history %s: %v", recorder.Body, err)
	}
	for i, want := range []struct {
		status string
		kwh    float64
	}{{"partial", 0}, {"complete", 3.198}, {"in_progress", 3.223}} {
		day := history.Days[4+i]
		if day.Status != want.status || day.Energy == nil || *day.Energy != want.kwh {
			t.Fatalf("unexpected day: %+v", day)
		}
	}
	recorder = httptest.NewRecorder()
	s.power(recorder, request)
	var points []powerPoint
	if err := json.Unmarshal(recorder.Body.Bytes(), &points); err != nil || len(points) != 3 || points[1].Watts != nil {
		t.Fatalf("power points %s: %v", recorder.Body, err)
	}
}

func TestLateReadingCompletesDayAfterMeterReset(t *testing.T) {
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "power.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(schema); err != nil {
		t.Fatal(err)
	}
	s := service{db: db, topic: "test", zone: time.UTC, period: 300}
	day := time.Date(2026, 11, 29, 0, 0, 0, 0, time.UTC)
	for _, sample := range []string{
		`{"Time":"2026-11-29T23:50:00","ENERGY":{"Total":5033.966,"Today":2.1}}`,
		`{"Time":"2026-11-30T01:00:00","ENERGY":{"Total":0.07,"Today":0.07}}`,
	} {
		if err := s.ingest([]byte(sample), day); err != nil {
			t.Fatal(err)
		}
	}
	check := func(status string, kwh float64) {
		t.Helper()
		got, err := s.readDay(t.Context(), day, false)
		if err != nil || got.Status != status || got.Energy == nil || *got.Energy != kwh {
			t.Fatalf("expected %s, %g kWh, got %+v: %v", status, kwh, got, err)
		}
	}
	check("partial", 2.1)
	if err := s.ingest([]byte(`{"Time":"2026-11-30T00:05:00","ENERGY":{"Total":0.01,"Yesterday":3.198}}`), day); err != nil {
		t.Fatal(err)
	}
	check("complete", 3.198)
}

func TestMonthlyComparisonAndHistoricalPower(t *testing.T) {
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "power.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(schema); err != nil {
		t.Fatal(err)
	}
	s := service{db: db, topic: "test", zone: time.UTC, period: 300}
	for _, sample := range []string{
		`{"Time":"2024-02-02T00:10:00","ENERGY":{"Yesterday":2}}`,
		`{"Time":"2024-03-02T00:10:00","ENERGY":{"Yesterday":3,"Power":50}}`,
		`{"Time":"2024-03-31T23:30:00","ENERGY":{"Today":1}}`,
	} {
		if err := s.ingest([]byte(sample), time.Now()); err != nil {
			t.Fatal(err)
		}
	}
	w := httptest.NewRecorder()
	s.monthly(w, httptest.NewRequest("GET", "/?month=2024-03", nil))
	var report struct {
		AvailableKwh, ChangePercent           float64
		ObservedDays, ElapsedDays, PairedDays int
	}
	if err := json.Unmarshal(w.Body.Bytes(), &report); err != nil || report.AvailableKwh != 4 || report.ChangePercent != 50 || report.ObservedDays != 2 || report.ElapsedDays != 31 || report.PairedDays != 1 {
		t.Fatalf("unexpected monthly comparison: %s", w.Body)
	}
	w = httptest.NewRecorder()
	s.power(w, httptest.NewRequest("GET", "/?date=2024-03-02", nil))
	var points []powerPoint
	if err := json.Unmarshal(w.Body.Bytes(), &points); err != nil || len(points) != 1 || points[0].Watts == nil || *points[0].Watts != 50 {
		t.Fatalf("unexpected historical points: %s", w.Body)
	}
}

func TestPowerRangesAndYearOfMonths(t *testing.T) {
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "power.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(schema); err != nil {
		t.Fatal(err)
	}
	s := service{db: db, topic: "test", zone: time.UTC, period: 300}
	now := time.Now().UTC()
	month := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	for _, sample := range []struct {
		day           time.Time
		clock         string
		power, energy int
	}{
		{month.AddDate(0, -12, 0), "00:00", 900, 900},
		{month.AddDate(0, -11, 0), "00:00", 0, 0},
		{now.AddDate(0, 0, -20), "02:00", 200, 2},
		{now.AddDate(0, 0, -1), "01:00", 10, 1},
		{now.AddDate(0, 0, -1), "01:05", 20, 2},
	} {
		payload := fmt.Sprintf(`{"Time":"%sT%s:00","ENERGY":{"Power":%d,"Today":%d}}`, sample.day.Format(time.DateOnly), sample.clock, sample.power, sample.energy)
		if err := s.ingest([]byte(payload), now); err != nil {
			t.Fatal(err)
		}
	}
	for _, tc := range []struct {
		period string
		want   []float64
	}{
		{"yesterday", []float64{10, 20}}, {"7", []float64{20}}, {"30", []float64{200, 20}},
	} {
		w := httptest.NewRecorder()
		s.power(w, httptest.NewRequest("GET", "/?range="+tc.period, nil))
		var points []powerPoint
		if err := json.Unmarshal(w.Body.Bytes(), &points); err != nil {
			t.Fatal(err)
		}
		var got []float64
		for _, p := range points {
			if p.Watts != nil {
				got = append(got, *p.Watts)
			}
		}
		if !slices.Equal(got, tc.want) {
			t.Fatalf("range %s: got %v", tc.period, got)
		}
	}
	w := httptest.NewRecorder()
	s.months(w, httptest.NewRequest("GET", "/", nil))
	var months []monthEnergy
	if err := json.Unmarshal(w.Body.Bytes(), &months); err != nil {
		t.Fatal(err)
	}
	if len(months) != 12 || months[0].Month != month.AddDate(0, -11, 0).Format("2006-01") || months[0].Energy == nil || *months[0].Energy != 0 || months[1].Energy != nil || months[11].Month != month.Format("2006-01") {
		t.Fatalf("unexpected months: %s", w.Body)
	}
}

func TestRollingPowerAcrossMidnight(t *testing.T) {
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "power.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(schema); err != nil {
		t.Fatal(err)
	}
	s := service{db: db, topic: "test", zone: time.FixedZone("UTC+8", 8*3600), period: 300}
	now := time.Date(2026, 12, 2, 2, 0, 0, 0, s.zone)
	for i, offset := range []time.Duration{-24*time.Hour - time.Second, -24 * time.Hour, -12*time.Hour - time.Second, -12 * time.Hour, -6*time.Hour - time.Second, -6 * time.Hour, 0, time.Second} {
		at := now.Add(offset)
		payload := fmt.Sprintf(`{"Time":"%s","ENERGY":{"Power":%d}}`, at.Format(time.RFC3339), []int{1000, 5, 10, 20, 900, 30, 0, 999}[i])
		if err := s.ingest([]byte(payload), now); err != nil {
			t.Fatal(err)
		}
	}
	for period, want := range map[string][]float64{"6h": {30, 0}, "12h": {20, 900, 30, 0}, "24h": {5, 10, 20, 900, 30, 0}} {
		w := httptest.NewRecorder()
		s.powerAt(w, httptest.NewRequest("GET", "/api/power/history?range="+period, nil), now)
		var points []powerPoint
		if err := json.Unmarshal(w.Body.Bytes(), &points); err != nil {
			t.Fatal(err)
		}
		var got []float64
		for _, p := range points {
			if p.Watts != nil {
				got = append(got, *p.Watts)
			}
		}
		if !slices.Equal(got, want) {
			t.Errorf("range %s: got %v, want %v", period, got, want)
		}
	}
}
