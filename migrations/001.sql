CREATE TABLE IF NOT EXISTS telemetry_samples (
 id INTEGER PRIMARY KEY,
 topic TEXT NOT NULL,
 sampled_at_utc INTEGER NOT NULL,
 received_at_utc INTEGER NOT NULL,
 sample_day TEXT NOT NULL,
 payload_sha256 BLOB NOT NULL,
 raw_payload BLOB NOT NULL,
 total_energy_mwh INTEGER,
 today_energy_mwh INTEGER,
 yesterday_energy_mwh INTEGER,
 period_energy_mwh INTEGER,
 power_w REAL,
 apparent_power_va REAL,
 reactive_power_var REAL,
 voltage_v REAL,
 current_a REAL,
 frequency_hz REAL,
 power_factor REAL,
 temperature_c REAL,
 sensor_id TEXT,
 total_start_time TEXT,
 meter_address INTEGER,
 UNIQUE(topic,sampled_at_utc,payload_sha256)
) STRICT;
CREATE INDEX IF NOT EXISTS telemetry_time ON telemetry_samples(topic,sampled_at_utc DESC,id DESC);
CREATE INDEX IF NOT EXISTS telemetry_day ON telemetry_samples(topic,sample_day,sampled_at_utc DESC,id DESC);
PRAGMA user_version = 1;
