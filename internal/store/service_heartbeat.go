package store

import (
	"context"
	"time"
)

type ServiceHeartbeat struct {
	Service     string `json:"service"`
	State       string `json:"state"`
	HeartbeatAt int64  `json:"heartbeat_at"`
	LastOKAt    int64  `json:"last_ok_at"`
	LastErrorAt int64  `json:"last_error_at"`
}

func (s *Store) UpdateServiceHeartbeat(service, state string, lastOKAt, lastErrorAt int64) error {
	if service == "" {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_, err := s.db.ExecContext(ctx, `
INSERT INTO twilight_service_heartbeats (service, state, heartbeat_at, last_ok_at, last_error_at)
VALUES ($1, $2, $3, $4, $5)
ON CONFLICT (service) DO UPDATE SET state=EXCLUDED.state, heartbeat_at=EXCLUDED.heartbeat_at,
last_ok_at=GREATEST(twilight_service_heartbeats.last_ok_at, EXCLUDED.last_ok_at),
last_error_at=GREATEST(twilight_service_heartbeats.last_error_at, EXCLUDED.last_error_at)`,
		service, state, time.Now().Unix(), lastOKAt, lastErrorAt)
	return err
}

func (s *Store) ServiceHeartbeats() (map[string]ServiceHeartbeat, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	rows, err := s.db.QueryContext(ctx, `SELECT service, state, heartbeat_at, last_ok_at, last_error_at FROM twilight_service_heartbeats`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := make(map[string]ServiceHeartbeat)
	for rows.Next() {
		var heartbeat ServiceHeartbeat
		if err := rows.Scan(&heartbeat.Service, &heartbeat.State, &heartbeat.HeartbeatAt, &heartbeat.LastOKAt, &heartbeat.LastErrorAt); err != nil {
			return nil, err
		}
		result[heartbeat.Service] = heartbeat
	}
	return result, rows.Err()
}
