package api

import (
	"context"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ttlCache is a small bounded cache for third-party reads. Bangumi/TMDB lookups
// are identical for every user typing the same title, and the clients had no
// cache at all: one admin search fanned out into one upstream request per
// keystroke-driven query, and subject lookups were re-fetched on every render.
type ttlCache struct {
	mu      sync.Mutex
	ttl     time.Duration
	maxSize int
	items   map[string]ttlCacheEntry
}

type ttlCacheEntry struct {
	value     any
	expiresAt time.Time
}

func newTTLCache(maxSize int, ttl time.Duration) *ttlCache {
	return &ttlCache{maxSize: maxSize, ttl: ttl, items: make(map[string]ttlCacheEntry, maxSize)}
}

func (c *ttlCache) get(key string) (any, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, ok := c.items[key]
	if !ok {
		return nil, false
	}
	if time.Now().After(entry.expiresAt) {
		delete(c.items, key)
		return nil, false
	}
	return entry.value, true
}

func (c *ttlCache) set(key string, value any) {
	c.mu.Lock()
	defer c.mu.Unlock()
	now := time.Now()
	for k, entry := range c.items {
		if now.After(entry.expiresAt) {
			delete(c.items, k)
		}
	}
	if len(c.items) >= c.maxSize {
		// Bounded and simple: drop everything rather than tracking recency.
		// A cold cache costs one upstream request per key, never unbounded RAM.
		c.items = make(map[string]ttlCacheEntry, c.maxSize)
	}
	c.items[key] = ttlCacheEntry{value: value, expiresAt: now.Add(c.ttl)}
}

var (
	bangumiSearchCache  = newTTLCache(256, 5*time.Minute)
	bangumiSubjectCache = newTTLCache(512, 30*time.Minute)
)

func (a *App) searchBangumi(ctx context.Context, query string, limit int) ([]map[string]any, error) {
	cacheKey := strconv.Itoa(limit) + "|" + strings.TrimSpace(query)
	if cached, ok := bangumiSearchCache.get(cacheKey); ok {
		if results, ok := cached.([]map[string]any); ok {
			return results, nil
		}
	}
	endpoint, err := bangumiEndpoint(a.cfg().BangumiAPIURL, "/search/subjects", url.Values{
		"limit":  {fmt.Sprint(limit)},
		"offset": {"0"},
	})
	if err != nil {
		return nil, err
	}
	body := map[string]any{
		"keyword": query,
		"sort":    "match",
		"filter":  map[string]any{"type": []int{2, 6}, "nsfw": true},
	}
	var payload map[string]any
	if err := postJSON(ctx, endpoint, a.bangumiSearchHeaders(), body, &payload); err != nil {
		return nil, err
	}
	rows, _ := payload["data"].([]any)
	results := make([]map[string]any, 0, len(rows))
	for _, row := range rows {
		item, _ := row.(map[string]any)
		if item != nil {
			results = append(results, bangumiToMedia(item))
		}
	}
	bangumiSearchCache.set(cacheKey, results)
	return results, nil
}

// bangumiSearchHeaders 为求片搜索单独拼 headers：只带基本 UA，不带全局 Token。
// bangumi 的 search/subjects 是无需鉴权的公开端点，而同步链路会把管理员配置的
// BangumiToken 复用为 Authorization（用于 /users/-/collections 等私有端点）。
// 若该 token 过期 / 无效，search/subjects 反而返回 401 使整个求片搜索失败。
// 求片搜索无需登录态，干脆不带凭据，既根治"过期 token 拖垮搜索"，也避免把
// 管理员 token 无谓地发到搜索端点。
func (a *App) bangumiSearchHeaders() map[string]string {
	return map[string]string{"User-Agent": "Twilight/1.0", "Accept": "application/json"}
}

func (a *App) getBangumi(ctx context.Context, id string) (map[string]any, error) {
	if !isPositiveNumericID(id) {
		return nil, fmt.Errorf("invalid Bangumi subject id")
	}
	if cached, ok := bangumiSubjectCache.get(id); ok {
		if subject, ok := cached.(map[string]any); ok {
			return subject, nil
		}
	}
	endpoint, err := bangumiEndpoint(a.cfg().BangumiAPIURL, "/subjects/"+id, nil)
	if err != nil {
		return nil, err
	}
	var payload map[string]any
	if err := getJSON(ctx, endpoint, a.bangumiSearchHeaders(), &payload); err != nil {
		return nil, err
	}
	subject := bangumiToMedia(payload)
	bangumiSubjectCache.set(id, subject)
	return subject, nil
}

func bangumiEndpoint(base, path string, values url.Values) (string, error) {
	base = strings.TrimSpace(base)
	if base == "" {
		base = "https://api.bgm.tv/v0"
	}
	// 与 Emby/Telegram/TMDB 共享 SSRF 否决：拒绝 link-local / 云元数据 IP /
	// 非 http(s) scheme / query+fragment。这里 base 可能本身已经带了 /v0
	// 路径后缀（兼容老配置），所以校验前用一份去掉 path 的"纯 base"喂给
	// validateOutboundBaseURL（它的语义是"裸 base URL 不应带 query/fragment"）。
	cleanedBase := base
	if cb, err := url.Parse(base); err == nil {
		probe := *cb
		probe.Path = ""
		probe.RawPath = ""
		cleanedBase = probe.String()
	}
	if _, err := validateOutboundBaseURL(cleanedBase, "Bangumi"); err != nil {
		return "", err
	}
	parsed, err := url.Parse(base)
	if err != nil {
		return "", err
	}
	parsed.Path = strings.TrimRight(parsed.Path, "/")
	if !strings.HasSuffix(parsed.Path, "/v0") {
		parsed.Path += "/v0"
	}
	parsed.Path += "/" + strings.TrimLeft(path, "/")
	if values != nil {
		parsed.RawQuery = values.Encode()
	}
	return parsed.String(), nil
}

func bangumiToMedia(item map[string]any) map[string]any {
	id := asString(item["id"])
	title := firstNonEmpty(asString(item["name_cn"]), asString(item["name"]), id)
	images, _ := item["images"].(map[string]any)
	poster := firstNonEmpty(asString(images["large"]), asString(images["common"]), asString(images["medium"]))
	result := mediaResultFromFields("bangumi", id, title, bangumiTypeName(int(numeric(item["type"]))), poster)
	result["original_title"] = firstNonEmpty(asString(item["name"]), title)
	result["overview"] = asString(item["summary"])
	result["release_date"] = asString(item["date"])
	if date := asString(item["date"]); len(date) >= 4 {
		result["year"] = date[:4]
	}
	rating, _ := item["rating"].(map[string]any)
	score := mediaFloat(rating["score"])
	result["vote_average"] = score
	result["rating"] = score
	if rank := int(numeric(rating["rank"])); rank > 0 {
		result["rank"] = rank
	}
	if voteCount := int(numeric(rating["total"])); voteCount > 0 {
		result["vote_count"] = voteCount
	}
	if episodes := int(numeric(item["eps"])); episodes > 0 {
		result["episodes"] = episodes
	}
	if volumes := int(numeric(item["volumes"])); volumes > 0 {
		result["volumes"] = volumes
	}
	if platform := strings.TrimSpace(asString(item["platform"])); platform != "" {
		result["platform"] = truncateString(platform, 80)
	}
	genres := mediaStringList(item["tags"], []string{"name"}, 8)
	if len(genres) > 0 {
		result["genres"] = genres
	}
	info := bangumiInfobox(item["infobox"])
	if aliases := info["别名"]; len(aliases) > 0 {
		result["aliases"] = aliases
	}
	if endDate := firstBangumiInfo(info, "播放结束", "发售日"); endDate != "" {
		result["end_date"] = endDate
	}
	if officialURL := firstBangumiInfo(info, "官方网站"); officialURL != "" {
		result["official_url"] = officialURL
	}
	if broadcast := firstBangumiInfo(info, "放送星期", "播放电视台"); broadcast != "" {
		result["broadcast"] = broadcast
	}
	creators := mergeMediaStringLists(8, info["导演"], info["原作"], info["系列构成"], info["脚本"], info["编剧"])
	if len(creators) > 0 {
		result["creators"] = creators
	}
	studios := mergeMediaStringLists(8, info["动画制作"], info["制作"], info["製作"])
	if len(studios) > 0 {
		result["studios"] = studios
	}
	cast := mergeMediaStringLists(8, info["主演"], info["演员"])
	if len(cast) > 0 {
		result["cast"] = cast
	}
	if countries := mergeMediaStringLists(5, info["国家"], info["地区"]); len(countries) > 0 {
		result["countries"] = countries
	}
	if languages := info["语言"]; len(languages) > 0 {
		result["languages"] = languages
	}
	result["extra"] = map[string]any{"rank": result["rank"], "type_id": item["type"], "eps": result["episodes"], "volumes": result["volumes"], "tags": genres}
	return result
}

func bangumiInfobox(value any) map[string][]string {
	rows, _ := value.([]any)
	result := make(map[string][]string, len(rows))
	for _, row := range rows {
		entry, _ := row.(map[string]any)
		key := strings.TrimSpace(asString(entry["key"]))
		if key == "" {
			continue
		}
		values := mediaStringList(entry["value"], []string{"v", "value", "name"}, 8)
		if len(values) > 0 {
			result[key] = values
		}
	}
	return result
}

func firstBangumiInfo(info map[string][]string, keys ...string) string {
	for _, key := range keys {
		if values := info[key]; len(values) > 0 {
			return values[0]
		}
	}
	return ""
}

func bangumiTypeName(t int) string {
	switch t {
	case 1:
		return "书籍"
	case 2:
		return "动画"
	case 3:
		return "音乐"
	case 4:
		return "游戏"
	case 6:
		return "三次元"
	default:
		return "未知"
	}
}

// isBangumiImageHost 判断主机是否属于 Bangumi 图床。求片帖子校验
// （media_request_info.go）依赖它；本地封面缓存已随 Bangumi 同步/管理功能一并移除。
func isBangumiImageHost(host string) bool {
	host = strings.ToLower(host)
	return strings.HasSuffix(host, ".bgm.tv") || strings.HasSuffix(host, ".bangumi.tv")
}
