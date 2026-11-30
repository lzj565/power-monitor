package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

type storedMQTT struct {
	mqttConfig
	Password string `json:"password"`
}
type fileConfig struct {
	MQTT   storedMQTT   `json:"mqtt"`
	Tariff tariffConfig `json:"tariff"`
}

func brokerURL(address string) string {
	address = strings.TrimSpace(address)
	if address != "" && !strings.Contains(address, "://") {
		return "tcp://" + address
	}
	return address
}

// On first start, import the previous SQLite settings or the deployment defaults.
func loadConfig(path string, db *sql.DB, defaults storedMQTT) (fileConfig, error) {
	var config fileConfig
	raw, err := os.ReadFile(path)
	if err == nil {
		if json.Unmarshal(raw, &config) != nil {
			return config, errors.New("invalid config.json format")
		}
	} else if errors.Is(err, os.ErrNotExist) {
		config.MQTT = defaults
		m := &config.MQTT
		err = db.QueryRow("SELECT broker,topic,client_id,username,password,period FROM mqtt_settings WHERE id=1").
			Scan(&m.Broker, &m.Topic, &m.ClientID, &m.Username, &m.Password, &m.Period)
		if err != nil && err != sql.ErrNoRows {
			return config, err
		}
		config.Tariff, err = readTariff(context.Background(), db)
		if err != nil {
			return config, err
		}
	} else {
		return config, err
	}
	config.MQTT.Broker = brokerURL(config.MQTT.Broker)
	c := config.MQTT.mqttConfig
	// The setup screen allows the broker and topic to be supplied after startup.
	if c.Broker == "" {
		c.Broker = "tcp://localhost:1883"
	}
	if c.Topic == "" {
		c.Topic = "unconfigured"
	}
	if field := invalidConfig(c); field != "" {
		return config, fmt.Errorf("invalid MQTT %s in configuration", field)
	}
	if msg := config.Tariff.invalid(); msg != "" {
		return config, fmt.Errorf("invalid tariff in configuration: %s", msg)
	}
	if raw == nil {
		err = saveConfig(path, config)
	}
	return config, err
}

func saveConfig(path string, config fileConfig) error {
	raw, err := json.MarshalIndent(config, "", "  ")
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".config-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err = tmp.Write(append(raw, '\n')); err == nil {
		err = tmp.Sync()
	}
	closeErr := tmp.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(tmp.Name(), path)
}
