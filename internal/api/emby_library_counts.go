package api

import (
	"context"
	"crypto/sha256"
	"strings"
	"sync"
	"time"
)

// Emby 媒体库计数（/Items/Counts）在一次仪表盘/设置页加载里会被多处读取：
// 用户 Emby 状态快照、/emby/stats、/system/emby-stats、仪表盘库统计。每次
// 都实时打上游会让一个页面刷新产生多份完全相同的远端请求。这里用一个短
// TTL 缓存合并它们，成功结果缓存 embyLibraryCountsSuccessTTL，失败结果只
// 缓存 embyLibraryCountsErrorTTL，避免 Emby 挂掉时每个请求都重试打满超时。
//
// 缓存键取「有效 Emby URL + Token」的 SHA-256：配置热重载换了地址或 Token
// 时键自动变化，旧结果自然失效，无需额外失效调用；同时不保留 Token 明文副本。
const (
	embyLibraryCountsSuccessTTL = 60 * time.Second
	embyLibraryCountsErrorTTL   = 15 * time.Second
	embyLibraryCountsTimeout    = 2500 * time.Millisecond
)

type embyLibraryCountsCache struct {
	mu      sync.Mutex
	key     [32]byte
	until   time.Time
	counts  map[string]int
	err     error
	hasData bool
	// inflight 合并同一个缓存键的并发缺失：仪表盘首屏同时读
	// /emby/status 与 /system/emby-stats 时，两个请求不该各发一次 /Items/Counts。
	inflight map[[32]byte]*embyLibraryCountsCall
}

type embyLibraryCountsCall struct {
	done   chan struct{}
	counts map[string]int
	err    error
}

// embyLibraryCountsCached 返回 {"movies","series","episodes"} 三项计数。
// 成功与失败都按短 TTL 缓存；未配置 Emby 时直接返回 nil, nil 且不缓存。
func (a *App) embyLibraryCountsCached(ctx context.Context) (map[string]int, error) {
	if !a.embyConfigured() {
		return nil, nil
	}
	cfg := a.cfg()
	key := sha256.Sum256([]byte(strings.TrimSpace(cfg.EmbyURL) + "\x00" + strings.TrimSpace(cfg.EmbyToken)))

	c := &a.embyLibraryCountsState
	c.mu.Lock()
	if c.hasData && c.key == key && time.Now().Before(c.until) {
		counts, err := c.counts, c.err
		c.mu.Unlock()
		return cloneIntMap(counts), err
	}
	// 同一个 key 已有在飞请求：等它而不重复发。
	if call := c.inflight[key]; call != nil {
		c.mu.Unlock()
		select {
		case <-call.done:
			return cloneIntMap(call.counts), call.err
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	call := &embyLibraryCountsCall{done: make(chan struct{})}
	if c.inflight == nil {
		c.inflight = map[[32]byte]*embyLibraryCountsCall{}
	}
	c.inflight[key] = call
	c.mu.Unlock()

	reqCtx, cancel := context.WithTimeout(ctx, embyLibraryCountsTimeout)
	defer cancel()
	var payload struct {
		MovieCount   int `json:"MovieCount"`
		SeriesCount  int `json:"SeriesCount"`
		EpisodeCount int `json:"EpisodeCount"`
	}
	err := a.embyGet(reqCtx, "/Items/Counts", &payload)

	var counts map[string]int
	if err == nil {
		counts = map[string]int{
			"movies":   max(payload.MovieCount, 0),
			"series":   max(payload.SeriesCount, 0),
			"episodes": max(payload.EpisodeCount, 0),
		}
	}

	ttl := embyLibraryCountsSuccessTTL
	if err != nil {
		ttl = embyLibraryCountsErrorTTL
	}
	c.mu.Lock()
	c.key = key
	c.until = time.Now().Add(ttl)
	c.counts = counts
	c.err = err
	c.hasData = true
	delete(c.inflight, key)
	call.counts, call.err = counts, err
	close(call.done)
	c.mu.Unlock()

	return cloneIntMap(counts), err
}

// cloneIntMap 防止调用方修改缓存中的 map。
func cloneIntMap(src map[string]int) map[string]int {
	if src == nil {
		return nil
	}
	dst := make(map[string]int, len(src))
	for k, v := range src {
		dst[k] = v
	}
	return dst
}
