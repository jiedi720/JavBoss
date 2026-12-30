package screenshot

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestWriteScreenshotTimeComment(t *testing.T) {
	// Minimal valid SOI + EOI JPEG bytes are enough to verify marker injection.
	original := []byte{0xff, 0xd8, 0xff, 0xd9}
	path := filepath.Join(t.TempDir(), "mpv_00-01-02.jpg")
	if err := os.WriteFile(path, original, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := writeScreenshotTimeComment(path, 62.345); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if data[0] != 0xff || data[1] != 0xd8 || data[2] != 0xff || data[3] != 0xfe {
		t.Fatalf("expected SOI + COM marker, got %x", data[:6])
	}
	text := string(data)
	if !strings.Contains(text, "video_time=00:01:02.345") {
		t.Fatalf("missing video time in %q", text)
	}
	if !strings.Contains(text, "captured_at=") {
		t.Fatalf("missing capture time in %q", text)
	}
	if !bytes.HasSuffix(data, original[2:]) {
		t.Fatal("original JPEG payload not preserved")
	}
	captured := strings.Split(strings.Split(text, "captured_at=")[1], "\x00")[0]
	if _, err := time.Parse(time.RFC3339, captured); err != nil {
		t.Fatalf("invalid captured_at %q: %v", captured, err)
	}
}
