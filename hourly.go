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

func (s service) intervalUsage(w http.ResponseWriter, r *http.Request) {
	var duration time.Duration
	var count int
	switch r.URL.Query().Get("days") {
	case "1":
		duration, count = 30*time.Minute, 48
	case "3":
		duration, count = time.Hour, 72
	default:
		http.Error(w, "days must be 1 or 3", http.StatusBadRequest)
		return
	}
	points, err := s.readIntervals(r.Context(), time.Now(), duration, count)
	respond(w, points, err)
}

type intervalPoint struct {
	Start      time.Time `json:"start"`
	End        time.Time `json:"end"`
	Energy     *float64  `json:"energyKwh"`
	Coverage   float64   `json:"coverage"`
	InProgress bool      `json:"inProgress"`
}

func (s service) readIntervals(ctx context.Context, now time.Time, duration time.Duration, count int) ([]intervalPoint, error) {
	now = time.Unix(now.Unix(), 0).In(s.zone)
	first := now.Add(-time.Duration(count) * duration)
	boundaries := []time.Time{first}
	width := int(duration / time.Minute)
	for at := first.Add(time.Duration(60-first.Second()) * time.Second); at.Before(now); at = at.Add(time.Minute) {
		if at.Minute()%width == 0 {
			boundaries = append(boundaries, at)
		}
	}
	boundaries = append(boundaries, now)
	buckets := make([]hourlyBucket, len(boundaries)-1)
	index := 0
	err := s.eachEnergySegment(ctx, first.Unix(), now.Unix(), func(clock time.Time, seconds int64, kwh float64) {
		for !clock.Before(boundaries[index+1]) {
			index++
		}
		buckets[index].energy += kwh
		buckets[index].covered += seconds
	})
	if err != nil {
		return nil, err
	}
	points := make([]intervalPoint, len(buckets))
	for i, bucket := range buckets {
		start, end := boundaries[i], boundaries[i+1]
		points[i] = intervalPoint{Start: start, End: end, Coverage: float64(bucket.covered) / end.Sub(start).Seconds(), InProgress: i == len(buckets)-1 && (now.Minute()%width != 0 || now.Second() != 0)}
		if bucket.covered > 0 {
			points[i].Energy = &bucket.energy
		}
	}
	return points, nil
}
