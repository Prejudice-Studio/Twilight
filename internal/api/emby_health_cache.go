package api

import (
	"context"
	"crypto/sha256"
	"fmt"
	"strings"
	"sync"
	"time"
)

// Emby /System/Info 健康探活（embyHealthDetailed）会被仪表盘 /emby/status、
// /system/health/emby、/admin/health/emby 等多处调用。每次实时打上游会让一个
// 页面刷新产生多份完全相同的远端请求，Emby 挂掉时更会每个请求都重试到超时。
// 这里用一个短 TTL 缓存合并它们：成功结果缓存 embyHealthSuccessTTL，失败结果
// 只缓存 embyHealthErrorTTL，避免故障期间把上游打满。
//
// 缓存键取「有效 Emby URL + Token」的 SHA-256：配置热重载换了地址或 Token 时键
// 自动变化，旧结果自然失效，无需额外失效调用；同时不保留 Token 明文副本。
const (
	embyHealthSuccessTTL = 30 * time.Second
	embyHealthErrorTTL   = 10 * time.Second
)

type embyHealthCache struct {
	mu      sync.Mutex
	key     [32]byte
	until   time.Time
	info    map[string]any
	err     error
	hasData bool
	// inflight 合并同一个缓存键的并发缺失，避免仪表盘同帧多次探活各发一次请求。
	inflight map[[32]byte]*embyHealthCall
}

type embyHealthCall struct {
	done chan struct{}
	info map[string]any
	err  error
}

// embyHealthCached 返回 Emby /System/Info(Public) 结果。成功与失败都按短 TTL
// 缓存；未配置 Emby 时直接返回错误且不缓存。
func (a *App) embyHealthCached(ctx context.Context) (map[string]any, error) {
	if !a.embyConfigured() {
		return nil, fmt.Errorf("Emby not configured")
	}
	cfg := a.cfg()
	key := sha256.Sum256([]byte(strings.TrimSpace(cfg.EmbyURL) + "\x00" + strings.TrimSpace(cfg.EmbyToken)))

	c := &a.embyHealthState
	c.mu.Lock()
	if c.hasData && c.key == key && time.Now().Before(c.until) {
		info, err := c.info, c.err
		c.mu.Unlock()
		return cloneAnyMap(info), err
	}
	if call := c.inflight[key]; call != nil {
		c.mu.Unlock()
		select {
		case <-call.done:
			return cloneAnyMap(call.info), call.err
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	call := &embyHealthCall{done: make(chan struct{})}
	if c.inflight == nil {
		c.inflight = map[[32]byte]*embyHealthCall{}
	}
	c.inflight[key] = call
	c.mu.Unlock()

	info, err := a.embyHealthDetailed(ctx)

	ttl := embyHealthSuccessTTL
	if err != nil {
		ttl = embyHealthErrorTTL
	}
	c.mu.Lock()
	c.key = key
	c.until = time.Now().Add(ttl)
	c.info = info
	c.err = err
	c.hasData = true
	delete(c.inflight, key)
	call.info, call.err = info, err
	close(call.done)
	c.mu.Unlock()

	return cloneAnyMap(info), err
}

// invalidateEmbyHealthCache drops the cached health probe. Called by
// invalidateEmbyConfigurationCaches so a hot-reloaded URL/token never reuses a
// probe from the previous server (the key already covers this, but an explicit
// reset keeps the invalidation contract obvious).
func (a *App) invalidateEmbyHealthCache() {
	c := &a.embyHealthState
	c.mu.Lock()
	c.hasData = false
	c.until = time.Time{}
	c.info = nil
	c.err = nil
	c.mu.Unlock()
}

// cloneAnyMap 防止调用方修改缓存中的 map 结构。
func cloneAnyMap(src map[string]any) map[string]any {
	if src == nil {
		return nil
	}
	dst := make(map[string]any, len(src))
	for k, v := range src {
		dst[k] = v
	}
	return dst
}
