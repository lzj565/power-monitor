package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"net/http"
	"time"
)

type tariffConfig struct {
	PeakStart    string     `json:"peakStart"`
	PeakEnd      string     `json:"peakEnd"`
	AnnualLimits []float64  `json:"annualLimits"`
	PeakPrices   []*float64 `json:"peakPrices"`
	ValleyPrices []*float64 `json:"valleyPrices"`
}

func price(value float64) *float64 { return &value }

func hangzhouTariff() tariffConfig {
	return tariffConfig{"08:00", "22:00", []float64{2760, 4800},
		[]*float64{price(.568), price(.618), price(.868)},
		[]*float64{price(.288), price(.338), price(.588)}}
}

type peakWindow struct {
	start, end int
}

func (c tariffConfig) peakWindow() peakWindow {
	start, _ := time.Parse("15:04", c.PeakStart)
	end, _ := time.Parse("15:04", c.PeakEnd)
	return peakWindow{start.Hour()*60 + start.Minute(), end.Hour()*60 + end.Minute()}
}

func (w peakWindow) contains(local time.Time) bool {
	minute := local.Hour()*60 + local.Minute()
	if w.start > w.end {
		return minute >= w.start || minute < w.end
	}
	return minute >= w.start && minute < w.end
}

func (c tariffConfig) invalid() string {
	for _, value := range []string{c.PeakStart, c.PeakEnd} {
		if _, err := time.Parse("15:04", value); err != nil || len(value) != 5 {
			return "峰段时间须使用 HH:mm 格式"
		}
	}
	if c.PeakStart == c.PeakEnd {
		return "峰段开始和结束时间必须不同"
	}
	if len(c.AnnualLimits) != 2 || c.AnnualLimits[0] <= 0 || c.AnnualLimits[1] <= c.AnnualLimits[0] {
		return "年度档位上限必须大于零且依次递增"
	}
	for _, prices := range [][]*float64{c.PeakPrices, c.ValleyPrices} {
		if len(prices) != 3 {
			return "请填写三个档位的峰谷单价"
		}
		for _, price := range prices {
			if price == nil || *price < 0 {
				return "峰谷单价不能为空或为负数"
			}
		}
	}
	return ""
}

func (m *mqttManager) tariffSettings(w http.ResponseWriter, r *http.Request) {
	if !m.authorizeSettings(w, r) {
		return
	}
	preset := hangzhouTariff()
	if r.Method == http.MethodGet {
		config, err := readTariff(r.Context(), m.db)
		respond(w, map[string]tariffConfig{"config": config, "preset": preset}, err)
		return
	}
	var update tariffConfig
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&update) != nil || decoder.Decode(new(any)) != io.EOF {
		http.Error(w, "无效的配置格式", 400)
		return
	}
	if message := update.invalid(); message != "" {
		http.Error(w, message, 400)
		return
	}
	raw, err := json.Marshal(update)
	if err == nil {
		_, err = m.db.ExecContext(r.Context(), `INSERT INTO tariff_settings(id,config) VALUES(1,?)
 ON CONFLICT(id) DO UPDATE SET config=excluded.config`, string(raw))
	}
	respond(w, map[string]tariffConfig{"config": update, "preset": preset}, err)
}

func readTariff(ctx context.Context, db *sql.DB) (tariffConfig, error) {
	config := hangzhouTariff()
	var data string
	err := db.QueryRowContext(ctx, "SELECT config FROM tariff_settings WHERE id=1").Scan(&data)
	if err == sql.ErrNoRows {
		return config, nil
	}
	if err != nil {
		return config, err
	}
	err = json.Unmarshal([]byte(data), &config)
	return config, err
}
