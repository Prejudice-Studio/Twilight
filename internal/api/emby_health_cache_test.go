package api

import (
	"errors"
	"strings"
	"testing"
)

func TestClassifyEmbyHealthError(t *testing.T) {
	cases := []struct {
		name string
		err  error
		want string
	}{
		{"nil", nil, "unknown"},
		{"not configured", errors.New("Emby not configured"), "not_configured"},
		{"timeout", errors.New("Get \"http://emby.local/System/Info\": context deadline exceeded"), "timeout"},
		{"connect refused", errors.New("dial tcp 127.0.0.1:8096: connect: connection refused"), "connection_failed"},
		{"dns", errors.New("dial tcp: lookup emby.local: no such host"), "connection_failed"},
		{"unauthorized", errors.New("remote status 401: Unauthorized"), "auth_failed"},
		{"forbidden", errors.New("remote status 403: Forbidden"), "forbidden"},
		{"http error", errors.New("remote status 502: Bad Gateway"), "http_error"},
		{"redirect", errors.New("remote status 302: cross-host redirect refused (Location=https://evil.example)"), "tls_or_redirect"},
		{"tls", errors.New("x509: certificate signed by unknown authority"), "tls_or_redirect"},
		{"empty", errors.New("Emby returned empty system info"), "empty_response"},
		{"other", errors.New("some unexpected failure"), "unreachable"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := classifyEmbyHealthError(tc.err)
			if got.Category != tc.want {
				t.Fatalf("category = %q, want %q", got.Category, tc.want)
			}
			if got.Message == "" {
				t.Fatalf("message must not be empty for %s", tc.name)
			}
		})
	}
}

// 分类结果必须能稳定展示，且不得回显上游地址等敏感内容。
func TestClassifyEmbyHealthErrorDoesNotLeakAddress(t *testing.T) {
	err := errors.New("dial tcp 10.0.0.5:8096: connect: connection refused")
	got := classifyEmbyHealthError(err)
	if strings.Contains(got.Message, "10.0.0.5") || strings.Contains(got.Message, "8096") {
		t.Fatalf("message leaked upstream address: %q", got.Message)
	}
}
