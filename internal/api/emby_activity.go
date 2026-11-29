package api

import (
	"context"
	"fmt"
	"net/http"
	"time"

	"github.com/prejudice-studio/twilight/internal/store"
	"go.uber.org/zap"
)

const (
	embyActivityFetchPageSize = 500
	embyActivityFetchLimit    = 20000
)

func (a *App) handleEmbyActivityLogs(w http.ResponseWriter, r *http.Request, _ Params) {
	limit := clamp(queryInt(r, "limit", 100), 1, 200)
	refreshed := false
	newEntries := 0

	if r.URL.Query().Get("refresh") == "1" {
		if !a.embyConfigured() {
			failWithCode(w, http.StatusBadGateway, ErrEmbyNotConfigured, "Emby not configured")
			return
		}
		sinceHours := clamp(queryInt(r, "since_hours", 24), 1, 720)
		count, err := a.fetchAndStoreEmbyActivityLogsSince(r.Context(), time.Now().Add(-time.Duration(sinceHours)*time.Hour))
		if err != nil {
			zap.L().Warn("fetch emby activity logs failed", zap.Error(err))
			failWithCode(w, http.StatusBadGateway, ErrInternal, "failed to fetch Emby activity logs")
			return
		}
		refreshed = true
		newEntries = count
	}

	logs := a.store().ListEmbyActivityLogs(0, limit)
	ok(w, "OK", map[string]any{
		"entries":     logs,
		"total":       len(logs),
		"refreshed":   refreshed,
		"new_entries": newEntries,
	})
}

// fetchAndStoreEmbyActivityLogs is the scheduler's incremental entry point.
func (a *App) fetchAndStoreEmbyActivityLogs(ctx context.Context) (int, error) {
	return a.fetchAndStoreEmbyActivityLogsSince(ctx, time.Now().Add(-24*time.Hour))
}

func (a *App) fetchAndStoreEmbyActivityLogsSince(ctx context.Context, since time.Time) (int, error) {
	type logEntry struct {
		Items []struct {
			ID            any    `json:"Id"`
			Type          string `json:"Type"`
			Name          string `json:"Name"`
			ItemID        string `json:"ItemId"`
			UserID        string `json:"UserId"`
			UserName      string `json:"UserName"`
			ShortOverview string `json:"ShortOverview"`
			Date          string `json:"Date"`
		} `json:"Items"`
		TotalRecordCount int `json:"TotalRecordCount"`
	}

	entries := make([]store.EmbyActivityLog, 0, embyActivityFetchPageSize)
	for startIndex := 0; startIndex < embyActivityFetchLimit; startIndex += embyActivityFetchPageSize {
		var resp logEntry
		path := fmt.Sprintf("/System/ActivityLog/Entries?StartIndex=%d&Limit=%d&HasUserId=true", startIndex, embyActivityFetchPageSize)
		if err := a.embyGet(ctx, path, &resp); err != nil {
			return 0, fmt.Errorf("emby activity log fetch: %w", err)
		}
		if len(resp.Items) == 0 {
			break
		}
		reachedWindowStart := false
		for _, item := range resp.Items {
			parsedDate := a.parseEmbyDate(item.Date)
			embyLogID := int64(numeric(item.ID))
			if embyLogID <= 0 {
				continue
			}
			itemID := item.ItemID
			entries = append(entries, store.EmbyActivityLog{
				EmbyLogID: embyLogID,
				Type:      item.Type,
				Name:      item.Name,
				ItemID:    itemID,
				UserID:    item.UserID,
				UserName:  item.UserName,
				Overview:  item.ShortOverview,
				Date:      parsedDate,
			})
			if !since.IsZero() && parsedDate > 0 && parsedDate < since.Unix() {
				reachedWindowStart = true
			}
		}
		if reachedWindowStart || len(entries) >= embyActivityFetchLimit || startIndex+len(resp.Items) >= resp.TotalRecordCount {
			break
		}
	}
	if len(entries) > embyActivityFetchLimit {
		entries = entries[:embyActivityFetchLimit]
	}
	added, err := a.store().SyncEmbyActivityLogs(entries)
	if err != nil {
		return added, err
	}
	return added, nil
}

func (a *App) parseEmbyDate(s string) int64 {
	if s == "" {
		return 0
	}
	formats := []string{
		time.RFC3339Nano,
		time.RFC3339,
		"2006-01-02T15:04:05.0000000",
		"2006-01-02T15:04:05.0000000Z",
	}
	for _, format := range formats {
		if parsed, err := time.Parse(format, s); err == nil {
			return parsed.Unix()
		}
	}
	return 0
}
