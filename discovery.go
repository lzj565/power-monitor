package main

import (
	"crypto/rand"
	"encoding/json"
	"io"
	"mime"
	"net/http"
	"sort"
	"time"

	mqtt "github.com/eclipse/paho.mqtt.golang"
)

// Use a separate clean session so discovery cannot replace the live collector.
func (m *mqttManager) discover(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if mediaType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); mediaType != "application/json" {
		http.Error(w, "需要 JSON 连接配置", http.StatusUnsupportedMediaType)
		return
	}
	var update mqttUpdate
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 256*1024))
	if decoder.Decode(&update) != nil || decoder.Decode(new(any)) != io.EOF {
		http.Error(w, "无效的连接配置", 400)
		return
	}
	update.Broker = brokerURL(update.Broker)
	update.Topic, update.ClientID, update.Period = "discovery", rand.Text()[:22], 300
	if invalidConfig(update.mqttConfig) != "" || len(update.Password) > 65535 {
		http.Error(w, "请检查连接地址与凭据", 400)
		return
	}
	m.mu.Lock()
	password, ok := m.connectionPassword(update)
	m.mu.Unlock()
	if !ok {
		http.Error(w, "请重新输入密码或选择无密码连接", 400)
		return
	}
	if !m.discovering.CompareAndSwap(false, true) {
		http.Error(w, "设备发现正在进行，请稍后重试", http.StatusTooManyRequests)
		return
	}
	defer m.discovering.Store(false)
	options := mqtt.NewClientOptions().AddBroker(update.Broker).SetClientID(update.ClientID).
		SetUsername(update.Username).SetPassword(password).SetAutoReconnect(false).SetConnectTimeout(4 * time.Second)
	client := mqtt.NewClient(options)
	connection := client.Connect()
	connection.Wait()
	if connection.Error() != nil {
		http.Error(w, "连接失败", 502)
		return
	}
	defer client.Disconnect(0)
	found := make(chan string, 128)
	sub := client.Subscribe("tele/+/SENSOR", 0, func(_ mqtt.Client, msg mqtt.Message) {
		var frame struct{ Energy *energy }
		if json.Unmarshal(msg.Payload(), &frame) == nil && frame.Energy != nil &&
			(frame.Energy.Total != "" || frame.Energy.Today != "" || frame.Energy.Power != nil) {
			select {
			case found <- msg.Topic():
			default:
			}
		}
	})
	if !sub.WaitTimeout(4*time.Second) || sub.Error() != nil || sub.(*mqtt.SubscribeToken).Result()["tele/+/SENSOR"] == 0x80 {
		http.Error(w, "无法订阅设备主题，请检查连接与订阅权限", 502)
		return
	}
	timer := time.NewTimer(30 * time.Second)
	defer timer.Stop()
	topics := map[string]bool{}
	for {
		select {
		case <-r.Context().Done():
			return
		case topic := <-found:
			if len(topics) < 128 {
				topics[topic] = true
			}
		case <-timer.C:
			list := make([]string, 0, len(topics))
			for topic := range topics {
				list = append(list, topic)
			}
			sort.Strings(list)
			respond(w, list, nil)
			return
		}
	}
}
