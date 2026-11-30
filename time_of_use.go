package main

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"time"
)

type usageTotals struct {
	PeakKwh    *float64 `json:"peakKwh"`
	ValleyKwh  *float64 `json:"valleyKwh"`
	PeakCost   *float64 `json:"peakCost"`
	ValleyCost *float64 `json:"valleyCost"`
	TotalCost  *float64 `json:"totalCost"`
	Coverage   float64  `json:"coverage"`
}

type usageDay struct {
	Date string `json:"date"`
	usageTotals
}

type timeOfUseReading struct {
	Days        []usageDay  `json:"days"`
	Total       usageTotals `json:"total"`
	PeakStart   string      `json:"peakStart"`
	PeakEnd     string      `json:"peakEnd"`
	PeakPrice   float64     `json:"peakPrice"`
	ValleyPrice float64     `json:"valleyPrice"`
}

type usageAccumulator struct {
	peak, valley float64
	seconds      int64
}

func (a usageAccumulator) totals(duration int64, peakPrice, valleyPrice float64) usageTotals {
	if a.seconds == 0 {
		return usageTotals{}
	}
	peakCost, valleyCost := a.peak*peakPrice, a.valley*valleyPrice
	totalCost := peakCost + valleyCost
	return usageTotals{&a.peak, &a.valley, &peakCost, &valleyCost, &totalCost, float64(a.seconds) / float64(duration)}
}

type usageSample struct {
	at, total int64
	address   sql.NullInt64
	start     sql.NullString
}

func (p usageSample) connectsTo(next usageSample, maxGap int64) bool {
	return next.at > p.at && next.at-p.at <= maxGap && next.total >= p.total &&
		(!p.address.Valid || !next.address.Valid || p.address.Int64 == next.address.Int64) &&
		(!p.start.Valid || !next.start.Valid || p.start.String == next.start.String)
}

func (s service) timeOfUse(w http.ResponseWriter, r *http.Request) {
	days := 7
	switch r.URL.Query().Get("days") {
	case "", "7":
	case "30":
		days = 30
	default:
		http.Error(w, "days must be 7 or 30", http.StatusBadRequest)
		return
	}
	result, err := s.readTimeOfUse(r.Context(), time.Now(), days)
	respond(w, result, err)
}

func (s service) readTimeOfUse(ctx context.Context, now time.Time, days int) (timeOfUseReading, error) {
	config, err := readTariff(ctx, s.db)
	if err != nil {
		return timeOfUseReading{}, err
	}
	if message := config.invalid(); message != "" {
		return timeOfUseReading{}, fmt.Errorf("invalid tariff: %s", message)
	}
	peakStart, _ := time.Parse("15:04", config.PeakStart)
	peakEnd, _ := time.Parse("15:04", config.PeakEnd)
	startMinute := peakStart.Hour()*60 + peakStart.Minute()
	endMinute := peakEnd.Hour()*60 + peakEnd.Minute()

	local := now.In(s.zone)
	first := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, s.zone).AddDate(0, 0, 1-days)
	start, end := first.Unix(), now.Unix()
	maxGap := 2 * s.period
	rows, err := s.db.QueryContext(ctx, `SELECT sampled_at_utc, total_energy_mwh, meter_address, total_start_time
 FROM telemetry_samples
 WHERE topic=? AND sampled_at_utc BETWEEN ? AND ? AND total_energy_mwh IS NOT NULL
 ORDER BY sampled_at_utc, id DESC`, s.topic, start-maxGap, end)
	if err != nil {
		return timeOfUseReading{}, err
	}
	defer rows.Close()
	buckets := make(map[string]usageAccumulator, days)
	var previous usageSample
	havePrevious := false
	for rows.Next() {
		var next usageSample
		if err := rows.Scan(&next.at, &next.total, &next.address, &next.start); err != nil {
			return timeOfUseReading{}, err
		}
		if havePrevious && next.at == previous.at {
			continue
		}
		if havePrevious && previous.connectsTo(next, maxGap) {
			kwhPerSecond := float64(next.total-previous.total) / 1e6 / float64(next.at-previous.at)
			// Tariff rules have minute precision. Walking elapsed time also
			// classifies both occurrences of a repeated local clock minute.
			for at := max(start, previous.at); at < next.at; {
				clock := time.Unix(at, 0).In(s.zone)
				seconds := min(int64(60-clock.Second()), next.at-at)
				minute := clock.Hour()*60 + clock.Minute()
				isPeak := minute >= startMinute && minute < endMinute
				if startMinute > endMinute {
					isPeak = minute >= startMinute || minute < endMinute
				}
				date := clock.Format(time.DateOnly)
				bucket := buckets[date]
				if isPeak {
					bucket.peak += float64(seconds) * kwhPerSecond
				} else {
					bucket.valley += float64(seconds) * kwhPerSecond
				}
				bucket.seconds += seconds
				buckets[date] = bucket
				at += seconds
			}
		}
		previous, havePrevious = next, true
	}
	if err := rows.Err(); err != nil {
		return timeOfUseReading{}, err
	}

	peakPrice, valleyPrice := *config.PeakPrices[0], *config.ValleyPrices[0]
	readings := make([]usageDay, 0, days)
	var total usageAccumulator
	for i := 0; i < days; i++ {
		day := first.AddDate(0, 0, i)
		date := day.Format(time.DateOnly)
		bucket := buckets[date]
		duration := min(end, day.AddDate(0, 0, 1).Unix()) - day.Unix()
		readings = append(readings, usageDay{date, bucket.totals(duration, peakPrice, valleyPrice)})
		total.peak += bucket.peak
		total.valley += bucket.valley
		total.seconds += bucket.seconds
	}
	return timeOfUseReading{
		Days: readings, Total: total.totals(end-start, peakPrice, valleyPrice),
		PeakStart: config.PeakStart, PeakEnd: config.PeakEnd,
		PeakPrice: peakPrice, ValleyPrice: valleyPrice,
	}, nil
}
