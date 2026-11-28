package api

import (
	"errors"
	"strings"
	"testing"
)

func TestClassifyEmbyError(t *testing.T) {
	cases := []struct {
		name string
		err  error
		want string
	}{
		{"nil", nil, "unknown"},
		{"not configured", errors.New("Emby not configured"), "not_configured"},
		{"not configured zh", errors.New("Emby API Token 未配置，拒绝发送未鉴权请求"), "not_configured"},
		{"invalid url", errors.New("Emby URL 协议不支持: \"ftp\"（仅允许 http / https）"), "invalid_url"},
		{"timeout", errors.New("Get \"http://emby.local/System/Info\": context deadline exceeded"), "timeout"},
		{"connect refused", errors.New("dial tcp 127.0.0.1:8096: connect: connection refused"), "connection_failed"},
		{"dns", errors.New("dial tcp: lookup emby.local: no such host"), "connection_failed"},
		{"unauthorized", errors.New("remote status 401: Unauthorized"), "auth_failed"},
		{"forbidden", errors.New("remote status 403: Forbidden"), "forbidden"},
		{"not found", errors.New("remote status 404: Not Found"), "not_found"},
		{"http error", errors.New("remote status 502: Bad Gateway"), "http_error"},
		{"redirect", errors.New("remote status 302: cross-host redirect refused (Location=https://evil.example)"), "tls_or_redirect"},
		{"tls", errors.New("x509: certificate signed by unknown authority"), "tls_or_redirect"},
		{"empty", errors.New("Emby returned empty system info"), "empty_response"},
		{"no id", errors.New("Emby did not return a user id"), "empty_response"},
		{"other", errors.New("some unexpected failure"), "unreachable"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := classifyEmbyError(tc.err)
			if got.Category != tc.want {
				t.Fatalf("category = %q, want %q", got.Category, tc.want)
			}
			if got.Message == "" || got.Label == "" {
				t.Fatalf("label/message must not be empty for %s", tc.name)
			}
		})
	}
}

// 分类结果必须能稳定展示，且不得回显上游地址等敏感内容。
func TestClassifyEmbyErrorDoesNotLeakAddress(t *testing.T) {
	for _, msg := range []string{
		"dial tcp 10.0.0.5:8096: connect: connection refused",
		"Get \"http://10.0.0.5:8096/Users\": context deadline exceeded",
		"remote status 502: Bad Gateway",
	} {
		got := classifyEmbyError(errors.New(msg))
		if strings.Contains(got.Message, "10.0.0.5") || strings.Contains(got.Message, "8096") {
			t.Fatalf("message leaked upstream address for %q: %q", msg, got.Message)
		}
	}
}
