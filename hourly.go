package main

import (
	"context"
	"net/http"
	"time"
)

type hourReading struct {
	Hour     int      `json:"hour"`
	Energy   *float64 `json:"energyKwh"`
	Coverage *float64 `json:"coverage"`
	Status   string   `json:"status"`
}

type hourlyDay struct {
	Date  string          `json:"date"`
	Hours [24]hourReading `json:"hours"`
}

type hourlyBucket struct {
	elapsed, covered int64
	energy           float64
}

func (s service) hourly(w http.ResponseWriter, r *http.Request) {
	days, err := s.readHourly(r.Context(), time.Now())
	respond(w, days, err)
}

func (s service) readHourly(ctx context.Context, now time.Time) ([]hourlyDay, error) {
	local := now.In(s.zone)
	today := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, s.zone)
	first := today.AddDate(0, 0, -6)
	start, end := first.Unix(), now.Unix()
	buckets := make(map[string]*[24]hourlyBucket, 7)
	days := make([]hourlyDay, 7)
	for i := range days {
		date := first.AddDate(0, 0, i).Format(time.DateOnly)
		days[i].Date = date
		buckets[date] = new([24]hourlyBucket)
	}
	s.eachLocalMinute(start, end, func(clock time.Time, seconds int64) {
		buckets[clock.Format(time.DateOnly)][clock.Hour()].elapsed += seconds
	})
	if err := s.eachEnergySegment(ctx, start, end, func(clock time.Time, seconds int64, kwh float64) {
		bucket := &buckets[clock.Format(time.DateOnly)][clock.Hour()]
		bucket.covered += seconds
		bucket.energy += kwh
	}); err != nil {
		return nil, err
	}
	for i := range days {
		for hour, bucket := range buckets[days[i].Date] {
			reading := hourReading{Hour: hour, Status: "missing"}
			switch {
			case bucket.covered > 0:
				coverage := float64(bucket.covered) / float64(bucket.elapsed)
				reading.Status, reading.Energy, reading.Coverage = "available", &bucket.energy, &coverage
			case i == len(days)-1 && hour > local.Hour():
				reading.Status = "future"
			}
			days[i].Hours[hour] = reading
		}
	}
	return days, nil
}
