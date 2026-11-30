package main

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	mqtt "github.com/eclipse/paho.mqtt.golang"
)

type mqttConfig struct {
	Broker   string `json:"broker"`
	Topic    string `json:"topic"`
	ClientID string `json:"clientId"`
	Username string `json:"username"`
	Period   int64  `json:"periodSeconds"`
}

type mqttManager struct {
	db       *sql.DB
	zone     *time.Location
	token    string
	ctx      context.Context
	mu       sync.Mutex
	config   mqttConfig
	password string
	status   *atomic.Int32
	cancel   context.CancelFunc
	done     chan struct{}
}

func (m *mqttManager) reader() service {
	m.mu.Lock()
	defer m.mu.Unlock()
	return service{m.db, m.config.Topic, m.zone, m.config.Period}
}

func (m *mqttManager) close() {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.cancel()
	<-m.done
}

func (m *mqttManager) start(config mqttConfig, password string) {
	if m.cancel != nil {
		m.cancel()
		<-m.done
	}
	ctx, cancel := context.WithCancel(m.ctx)
	done := make(chan struct{})
	status := new(atomic.Int32)
	m.config, m.password, m.status, m.cancel, m.done = config, password, status, cancel, done
	s := service{m.db, config.Topic, m.zone, config.Period}
	go func() {
		defer close(done)
		for ctx.Err() == nil {
			status.Store(0)
			options := mqtt.NewClientOptions().AddBroker(config.Broker).SetClientID(config.ClientID).
				SetUsername(config.Username).SetPassword(password).SetConnectTimeout(3 * time.Second).
				SetWriteTimeout(3 * time.Second).SetAutoReconnect(false).SetOrderMatters(false)
			lost := make(chan struct{}, 1)
			options.OnConnectionLost = func(_ mqtt.Client, _ error) {
				select {
				case lost <- struct{}{}:
				default:
				}
			}
			client := mqtt.NewClient(options)
			connected := client.Connect()
			if connected.Wait() && connected.Error() == nil && ctx.Err() == nil {
				token := client.Subscribe(config.Topic, 1, func(_ mqtt.Client, message mqtt.Message) {
					if ctx.Err() == nil {
						if err := s.ingest(message.Payload(), time.Now()); err != nil {
							log.Print("MQTT sample rejected")
						}
					}
				})
				if token.WaitTimeout(3*time.Second) && token.Error() == nil && token.(*mqtt.SubscribeToken).Result()[config.Topic] != 0x80 {
					status.Store(1)
					select {
					case <-ctx.Done():
					case <-lost:
					}
				}
			}
			client.Disconnect(100)
			status.Store(2)
			select {
			case <-ctx.Done():
				return
			case <-time.After(5 * time.Second):
			}
		}
	}()
}

func invalidConfig(c mqttConfig) string {
	u, err := url.Parse(c.Broker)
	if err != nil || (u.Scheme != "tcp" && u.Scheme != "ssl") || u.Hostname() == "" ||
		u.User != nil || u.Path != "" || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" {
		return "broker"
	}
	port, err := strconv.Atoi(u.Port())
	if err != nil || port < 1 || port > 65535 {
		return "broker"
	}
	if strings.TrimSpace(c.Topic) == "" || len(c.Topic) > 65535 || strings.ContainsAny(c.Topic, "+#\x00") {
		return "topic"
	}
	if strings.TrimSpace(c.ClientID) == "" || len(c.ClientID) > 65535 || strings.ContainsRune(c.ClientID, 0) {
		return "clientId"
	}
	if len(c.Username) > 65535 || strings.ContainsRune(c.Username, 0) {
		return "username"
	}
	if c.Period < 1 || c.Period > 2147483647 {
		return "periodSeconds"
	}
	return ""
}

func (m *mqttManager) settings(w http.ResponseWriter, r *http.Request) {
	if !m.authorizeSettings(w, r) {
		return
	}
	if r.Method == http.MethodGet {
		m.mu.Lock()
		defer m.mu.Unlock()
		m.writeSettings(w)
		return
	}
	var update struct {
		mqttConfig
		Password      string `json:"password"`
		ClearPassword bool   `json:"clearPassword"`
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 256*1024))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&update); err != nil || decoder.Decode(new(any)) != io.EOF {
		http.Error(w, "invalid JSON", http.StatusBadRequest)
		return
	}
	field := invalidConfig(update.mqttConfig)
	if len(update.Password) > 65535 || (update.ClearPassword && update.Password != "") {
		field = "password"
	}
	if field != "" {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]string{"field": field})
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	password := m.password
	if update.ClearPassword || update.Password != "" {
		password = update.Password
	}
	c := update.mqttConfig
	_, err := m.db.ExecContext(r.Context(), `INSERT INTO mqtt_settings VALUES (1,?,?,?,?,?,?)
 ON CONFLICT(id) DO UPDATE SET broker=excluded.broker,topic=excluded.topic,
 client_id=excluded.client_id,username=excluded.username,password=excluded.password,period=excluded.period`,
		c.Broker, c.Topic, c.ClientID, c.Username, password, c.Period)
	if err != nil {
		respond(w, nil, err)
		return
	}
	if c != m.config || password != m.password {
		m.start(c, password)
	}
	m.writeSettings(w)
}

func (m *mqttManager) writeSettings(w http.ResponseWriter) {
	respond(w, struct {
		mqttConfig
		HasPassword bool   `json:"hasPassword"`
		Status      string `json:"status"`
	}{m.config, m.password != "", []string{"connecting", "subscribed", "retrying"}[m.status.Load()]}, nil)
}

func (m *mqttManager) authorizeSettings(w http.ResponseWriter, r *http.Request) bool {
	w.Header().Set("Cache-Control", "no-store")
	if m.token == "" {
		http.Error(w, "settings disabled", http.StatusServiceUnavailable)
		return false
	}
	provided, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	actual, expected := sha256.Sum256([]byte(provided)), sha256.Sum256([]byte(m.token))
	if !ok || subtle.ConstantTimeCompare(actual[:], expected[:]) != 1 {
		http.Error(w, "invalid admin token", http.StatusUnauthorized)
		return false
	}
	return true
}
