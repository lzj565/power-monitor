package main

import (
	"database/sql"
	"fmt"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"testing"
	"time"
)

func BenchmarkTelemetryContention(b *testing.B) {
	for _, scenario := range []string{"ingest-only", "concurrent"} {
		b.Run(scenario, func(b *testing.B) {
			db, err := sql.Open("sqlite", filepath.Join(b.TempDir(), "bench.db"))
			if err != nil {
				b.Fatal(err)
			}
			defer db.Close()
			db.SetMaxOpenConns(1)
			if _, err := db.Exec("PRAGMA journal_mode=WAL;" + schema); err != nil {
				b.Fatal(err)
			}
			now := time.Now().UTC().Truncate(5 * time.Minute)
			s := service{db: db, zone: time.UTC, topic: "meter", period: 300, tariff: hangzhouTariff()}
			ingest := func(at time.Time, total int) error {
				raw := fmt.Sprintf(`{"Time":%q,"ENERGY":{"Total":%d,"Power":100}}`, at.Format(time.RFC3339), total)
				return s.ingest([]byte(raw), now)
			}
			for i := 0; i < 8640; i++ {
				if err := ingest(now.Add(time.Duration(i-8640)*5*time.Minute), i); err != nil {
					b.Fatal(err)
				}
			}
			power := func() error {
				w := httptest.NewRecorder()
				s.power(w, httptest.NewRequest("GET", "/api/power/history?range=30", nil))
				if w.Code != 200 {
					return fmt.Errorf("power: HTTP %d", w.Code)
				}
				return nil
			}
			tariff := func() error { _, err := s.readTimeOfUse(b.Context(), now, 30); return err }
			writes, powers, tariffs := make([]time.Duration, 0, b.N), make([]time.Duration, 0, b.N), make([]time.Duration, 0, b.N)
			type result struct {
				elapsed time.Duration
				err     error
			}
			run := func(fn func() error, ch chan<- result) {
				start := time.Now()
				err := fn()
				ch <- result{time.Since(start), err}
			}
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				var powerDone, tariffDone chan result
				if scenario == "concurrent" {
					powerDone, tariffDone = make(chan result, 1), make(chan result, 1)
					go run(power, powerDone)
					go run(tariff, tariffDone)
					// Model an incoming sample while the two dashboard requests are active.
					time.Sleep(time.Millisecond)
				}
				start := time.Now()
				if err := ingest(now.Add(-time.Duration(i+1)*time.Second), 8640); err != nil {
					b.Fatal(err)
				}
				writes = append(writes, time.Since(start))
				if scenario == "concurrent" {
					p, t := <-powerDone, <-tariffDone
					if p.err != nil || t.err != nil {
						b.Fatalf("queries: %v %v", p.err, t.err)
					}
					powers, tariffs = append(powers, p.elapsed), append(tariffs, t.elapsed)
				}
			}
			b.StopTimer()
			report := func(samples []time.Duration, label string) {
				if len(samples) == 0 {
					return
				}
				slices.Sort(samples)
				b.ReportMetric(float64(samples[(len(samples)*95+99)/100-1])/float64(time.Millisecond), label)
			}
			report(writes, "write-p95-ms")
			report(powers, "power-p95-ms")
			report(tariffs, "tariff-p95-ms")
		})
	}
}
