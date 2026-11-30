package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"time"
)

type dayReading struct {
	Date   string   `json:"date"`
	Energy *float64 `json:"energyKwh"`
	Status string   `json:"status"`
}

func (s service) readDay(ctx context.Context, day time.Time, current bool) (dayReading, error) {
	result := dayReading{Date: day.Format(time.DateOnly), Status: "missing"}
	if !current {
		value, err := s.dayValue(ctx, day.AddDate(0, 0, 1), true)
		if err != nil {
			return result, err
		}
		if value != nil {
			result.Energy, result.Status = value, "complete"
			return result, nil
		}
	}
	value, err := s.dayValue(ctx, day, false)
	if value != nil {
		result.Energy, result.Status = value, "partial"
		if current {
			result.Status = "in_progress"
		}
	}
	return result, err
}

func (s service) dayValue(ctx context.Context, day time.Time, yesterday bool) (*float64, error) {
	column := "today_energy_mwh"
	if yesterday {
		column = "yesterday_energy_mwh"
	}
	var value float64
	err := s.db.QueryRowContext(ctx, `SELECT `+column+` / 1000000.0 FROM telemetry_samples
 WHERE topic=? AND sample_day=? AND `+column+` IS NOT NULL
 ORDER BY sampled_at_utc DESC,id DESC LIMIT 1`, s.topic, day.Format(time.DateOnly)).Scan(&value)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &value, nil
}

func respond(w http.ResponseWriter, value any, err error) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	if err != nil {
		log.Print(err)
		w.WriteHeader(http.StatusInternalServerError)
		value = map[string]string{"error": "query failed"}
	}
	json.NewEncoder(w).Encode(value)
}

func (s service) daily(w http.ResponseWriter, r *http.Request) {
	days := 7
	switch r.URL.Query().Get("days") {
	case "", "7":
	case "30":
		days = 30
	default:
		http.Error(w, "days must be 7 or 30", http.StatusBadRequest)
		return
	}
	now := time.Now().In(s.zone)
	readings := make([]dayReading, 0, days)
	counts := map[string]int{"complete": 0, "partial": 0, "in_progress": 0, "missing": 0}
	var complete, available *float64
	for i := days - 1; i >= 0; i-- {
		d, err := s.readDay(r.Context(), now.AddDate(0, 0, -i), i == 0)
		if err != nil {
			respond(w, nil, err)
			return
		}
		counts[d.Status]++
		readings = append(readings, d)
		if d.Energy != nil {
			if available == nil {
				available = new(float64)
			}
			*available += *d.Energy
			if d.Status == "complete" {
				if complete == nil {
					complete = new(float64)
				}
				*complete += *d.Energy
			}
		}
	}
	respond(w, map[string]any{"days": readings, "counts": counts, "completeKwh": complete, "availableKwh": available}, nil)
}

func (s service) summary(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	now := time.Now().In(s.zone)
	latest := struct {
		SampledAt   time.Time `json:"sampledAt"`
		Total       *float64  `json:"total"`
		Power       *float64  `json:"power"`
		Apparent    *float64  `json:"apparent"`
		Reactive    *float64  `json:"reactive"`
		Voltage     *float64  `json:"voltage"`
		Current     *float64  `json:"current"`
		Frequency   *float64  `json:"frequency"`
		Factor      *float64  `json:"factor"`
		Temperature *float64  `json:"temperature"`
	}{}
	var at int64
	err := s.db.QueryRowContext(ctx, `SELECT sampled_at_utc,total_energy_mwh/1000000.0,power_w,apparent_power_va,
 reactive_power_var,voltage_v,current_a,frequency_hz,power_factor,temperature_c
 FROM telemetry_samples WHERE topic=? ORDER BY sampled_at_utc DESC,id DESC LIMIT 1`, s.topic).
		Scan(&at, &latest.Total, &latest.Power, &latest.Apparent, &latest.Reactive, &latest.Voltage, &latest.Current, &latest.Frequency, &latest.Factor, &latest.Temperature)
	var sample any
	status := "empty"
	if err == nil {
		latest.SampledAt = time.Unix(at, 0).In(s.zone)
		sample = latest
		status = "current"
		if now.Unix()-at > 2*s.period {
			status = "stale"
		}
	} else if !errors.Is(err, sql.ErrNoRows) {
		respond(w, nil, err)
		return
	}
	today, err := s.readDay(ctx, now, true)
	if err != nil {
		respond(w, nil, err)
		return
	}
	yesterday, err := s.readDay(ctx, now.AddDate(0, 0, -1), false)
	var tariffPeriod *string
	config, tariffErr := readTariff(ctx, s.db)
	if tariffErr != nil {
		log.Printf("read current tariff: %v", tariffErr)
	} else if message := config.invalid(); message != "" {
		log.Printf("invalid current tariff: %s", message)
	} else {
		period := "valley"
		if config.peakWindow().contains(now) {
			period = "peak"
		}
		tariffPeriod = &period
	}
	respond(w, map[string]any{
		"latest": sample, "status": status, "today": today, "yesterday": yesterday,
		"tariffPeriod": tariffPeriod,
	}, err)
}

type powerPoint struct {
	Time  time.Time `json:"time"`
	Watts *float64  `json:"watts"`
}

func (s service) power(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.QueryContext(r.Context(), `SELECT sampled_at_utc,power_w FROM (
 SELECT sampled_at_utc,power_w,ROW_NUMBER() OVER (PARTITION BY sampled_at_utc ORDER BY id DESC) AS rank
 FROM telemetry_samples WHERE topic=? AND sample_day=? AND power_w IS NOT NULL)
 WHERE rank=1 ORDER BY sampled_at_utc`, s.topic, time.Now().In(s.zone).Format(time.DateOnly))
	if err != nil {
		respond(w, nil, err)
		return
	}
	defer rows.Close()
	points := make([]powerPoint, 0)
	var previous int64
	for rows.Next() {
		var at int64
		var watts float64
		if err := rows.Scan(&at, &watts); err != nil {
			respond(w, nil, err)
			return
		}
		if len(points) > 0 && at-previous > 2*s.period {
			points = append(points, powerPoint{Time: time.Unix(previous+(at-previous)/2, 0).In(s.zone)})
		}
		points = append(points, powerPoint{time.Unix(at, 0).In(s.zone), &watts})
		previous = at
	}
	respond(w, points, rows.Err())
}
