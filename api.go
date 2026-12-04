package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"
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
	case "", "7", "month":
	case "30":
		days = 30
	default:
		http.Error(w, "days must be 7, 30 or month", http.StatusBadRequest)
		return
	}
	now := time.Now().In(s.zone)
	start := now.AddDate(0, 0, 1-days)
	if r.URL.Query().Get("days") == "month" {
		start = now.AddDate(0, 0, 1-now.Day())
	}
	readings, err := s.rangeDays(r.Context(), start, now, now)
	if err != nil {
		respond(w, nil, err)
		return
	}
	counts := map[string]int{"complete": 0, "partial": 0, "in_progress": 0, "missing": 0}
	var complete, available *float64
	for _, d := range readings {
		counts[d.Status]++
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

func (s service) rangeDays(ctx context.Context, start, end, now time.Time) ([]dayReading, error) {
	today := now.Format(time.DateOnly)
	rows, err := s.db.QueryContext(ctx, `WITH RECURSIVE dates(day) AS (
	VALUES (?) UNION ALL SELECT date(day,'+1 day') FROM dates WHERE day < ?
	) SELECT day,
	(SELECT today_energy_mwh/1000000.0 FROM telemetry_samples WHERE topic=? AND sample_day=day
	 AND today_energy_mwh IS NOT NULL ORDER BY sampled_at_utc DESC,id DESC LIMIT 1),
	CASE WHEN day < ? THEN (SELECT yesterday_energy_mwh/1000000.0 FROM telemetry_samples WHERE topic=? AND sample_day=date(day,'+1 day')
	 AND yesterday_energy_mwh IS NOT NULL ORDER BY sampled_at_utc DESC,id DESC LIMIT 1) END FROM dates ORDER BY day`, start.Format(time.DateOnly), end.Format(time.DateOnly), s.topic, today, s.topic)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var result []dayReading
	for rows.Next() {
		d := dayReading{Status: "missing"}
		var complete *float64
		if err := rows.Scan(&d.Date, &d.Energy, &complete); err != nil {
			return nil, err
		}
		switch {
		case complete != nil:
			d.Status, d.Energy = "complete", complete
		case d.Energy != nil && d.Date == today:
			d.Status = "in_progress"
		case d.Energy != nil:
			d.Status = "partial"
		}
		result = append(result, d)
	}
	return result, rows.Err()
}

func (s service) monthly(w http.ResponseWriter, r *http.Request) {
	now := time.Now().In(s.zone)
	month := r.URL.Query().Get("month")
	if month == "" {
		month = now.Format("2006-01")
	}
	start, err := time.ParseInLocation("2006-01", month, s.zone)
	if err != nil || start.After(now) {
		http.Error(w, "invalid month", 400)
		return
	}
	end := start.AddDate(0, 1, -1)
	if end.After(now) {
		end = now
	}
	days, err := s.rangeDays(r.Context(), start.AddDate(0, -1, 0), end, now)
	if err != nil {
		respond(w, nil, err)
		return
	}
	priorDays := start.AddDate(0, 0, -1).Day()
	var available *float64
	var paired, previous float64
	var pairs, observed int
	for i, d := range days[priorDays:] {
		if d.Energy != nil {
			if available == nil {
				available = new(float64)
			}
			*available += *d.Energy
			observed++
		}
		if i < priorDays && d.Status == "complete" && days[i].Status == "complete" {
			pairs++
			paired += *d.Energy
			previous += *days[i].Energy
		}
	}
	var change *float64
	if previous > 0 {
		v := (paired - previous) / previous * 100
		change = &v
	}
	respond(w, map[string]any{"month": month, "availableKwh": available, "observedDays": observed, "elapsedDays": end.Day(), "pairedDays": pairs, "changePercent": change}, nil)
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
	config := s.tariff
	if message := config.invalid(); message != "" {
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
	s.powerAt(w, r, time.Now().In(s.zone))
}

func (s service) powerAt(w http.ResponseWriter, r *http.Request, now time.Time) {
	day := now.Format(time.DateOnly)
	queryParams := r.URL.Query()
	period := queryParams.Get("range")
	if date := queryParams.Get("date"); date != "" {
		if period != "" {
			http.Error(w, "choose either date or range", http.StatusBadRequest)
			return
		}
		if _, err := time.Parse(time.DateOnly, date); err != nil {
			http.Error(w, "invalid date", http.StatusBadRequest)
			return
		}
		day = date
	}
	start := day
	hourly := false
	var cutoff int64
	switch period {
	case "":
	case "6h", "12h", "24h":
		duration, _ := time.ParseDuration(period)
		from := now.Add(-duration)
		start = from.Format(time.DateOnly)
		cutoff = from.Unix()
	case "yesterday":
		day = now.AddDate(0, 0, -1).Format(time.DateOnly)
		start = day
	case "1", "3", "7", "30":
		count, _ := strconv.Atoi(period)
		from := now.AddDate(0, 0, -count)
		start = from.Format(time.DateOnly)
		cutoff = from.Unix()
		hourly = count > 1
	default:
		http.Error(w, "invalid range", 400)
		return
	}
	query := `SELECT sampled_at_utc,power_w FROM (
 SELECT sampled_at_utc,power_w,ROW_NUMBER() OVER (PARTITION BY sampled_at_utc ORDER BY id DESC) AS rank
 FROM telemetry_samples WHERE topic=? AND sample_day BETWEEN ? AND ? AND sampled_at_utc >= ? AND power_w IS NOT NULL)
 WHERE rank=1`
	if hourly {
		query = `SELECT sampled_at_utc,power_w FROM (SELECT *,ROW_NUMBER() OVER (PARTITION BY sampled_at_utc/3600 ORDER BY power_w DESC,sampled_at_utc) AS peak FROM (` + query + `)) WHERE peak=1`
	}
	args := []any{s.topic, start, day, cutoff}
	if period == "6h" || period == "12h" || period == "24h" {
		query += " AND sampled_at_utc <= ?"
		args = append(args, now.Unix())
	}
	rows, err := s.db.QueryContext(r.Context(), query+" ORDER BY sampled_at_utc", args...)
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
		gap := at-previous > 2*s.period
		if hourly {
			gap = at/3600-previous/3600 > 1
		}
		if len(points) > 0 && gap {
			points = append(points, powerPoint{Time: time.Unix(previous+(at-previous)/2, 0).In(s.zone)})
		}
		points = append(points, powerPoint{time.Unix(at, 0).In(s.zone), &watts})
		previous = at
	}
	respond(w, points, rows.Err())
}

type monthEnergy struct {
	Month    string   `json:"month"`
	Energy   *float64 `json:"energyKwh"`
	Observed int      `json:"observedDays"`
}

func (s service) months(w http.ResponseWriter, r *http.Request) {
	today := time.Now().In(s.zone)
	start := time.Date(today.Year(), today.Month()-11, 1, 0, 0, 0, 0, s.zone)
	days, err := s.rangeDays(r.Context(), start, today, today)
	if err != nil {
		respond(w, nil, err)
		return
	}
	months := make([]monthEnergy, 0, 12)
	for _, d := range days {
		month := d.Date[:7]
		if len(months) == 0 || months[len(months)-1].Month != month {
			months = append(months, monthEnergy{Month: month})
		}
		if d.Energy != nil {
			m := &months[len(months)-1]
			if m.Energy == nil {
				m.Energy = new(float64)
			}
			*m.Energy += *d.Energy
			m.Observed++
		}
	}
	respond(w, months, nil)
}
