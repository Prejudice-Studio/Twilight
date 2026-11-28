package api

import (
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"github.com/prejudice-studio/twilight/internal/config"
	"github.com/prejudice-studio/twilight/internal/migration"
	"github.com/prejudice-studio/twilight/internal/store"
)

var testPNGBytes = []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 0, 0, 0, 0, 'b', 'g'}

// 迁移导入资源：不符合命名空间白名单的文件名不写盘并在计划里列出。
func TestPlanMigrationResourcesSkipsDisallowedNames(t *testing.T) {
	root := t.TempDir()
	app := &App{}
	app.runtime.Store(&runtimeState{cfg: config.Config{UploadDir: root}})
	paths := map[string]bool{
		"resources/avatars/evil.svg":                false,
		"resources/avatars/0123456789abcdef.webp":   true,
		"resources/tickets/42/0123456789abcdef.png": true,
		"resources/tickets/42/reply/index.html":     false,
		"resources/bangumi/123.jpg":                 true,
	}
	archive := migration.Archive{Files: map[string][]byte{}}
	for p := range paths {
		archive.Manifest.Files = append(archive.Manifest.Files, migration.FileEntry{Path: p, Kind: "resource", Size: 1})
		archive.Files[p] = []byte("x")
	}
	plan, err := app.planMigrationResources(archive)
	if err != nil {
		t.Fatal(err)
	}
	planned := map[string]bool{}
	for _, entry := range plan.Entries {
		planned[entry.LogicalPath] = true
	}
	for p, allowed := range paths {
		if planned[p] != allowed {
			t.Fatalf("resource %q planned=%v, want %v", p, planned[p], allowed)
		}
	}
}

// handleAsset 背景归属必须精确比对图片字段，不能用子串包含。
func TestUserBackgroundAssetOwnershipIsExact(t *testing.T) {
	app := newTestApp(t)
	cookies := registerAndLogin(t, app, "alice", "Alice123456")
	u, ok := app.store().FindUserByUsername("alice")
	if !ok {
		t.Fatal("user missing")
	}
	const name = "0123456789abcdef.png"
	dir := filepath.Join(app.cfg().UploadDir, "background")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, name), testPNGBytes, 0o600); err != nil {
		t.Fatal(err)
	}
	// 背景配置里只在非图片字段出现了该文件名。
	if _, err := app.store().UpdateUser(u.UID, func(user *store.User) error {
		user.Background = `{"lightBg":"","note":"` + name + `"}`
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	rr := doJSON(app, http.MethodGet, "/api/v1/users/assets/background/"+name, "", cookies)
	if rr.Code != http.StatusNotFound {
		t.Fatalf("substring match must not grant access: status=%d", rr.Code)
	}
	if _, err := app.store().UpdateUser(u.UID, func(user *store.User) error {
		user.Background = `{"lightBgImage":"url(\"/api/v1/users/assets/background/` + name + `\")"}`
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	rr = doJSON(app, http.MethodGet, "/api/v1/users/assets/background/"+name, "", cookies)
	if rr.Code != http.StatusOK {
		t.Fatalf("owner should read referenced background: status=%d body=%s", rr.Code, rr.Body.String())
	}
}
