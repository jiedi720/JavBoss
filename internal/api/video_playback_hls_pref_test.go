package api

import (
	"testing"

	"javboss/internal/util"
)

func TestPrefersHLSTranscodeForSdNtsc(t *testing.T) {
	cases := []struct {
		name     string
		info     *util.VideoMetadata
		duration int64
		want     bool
	}{
		{"old sd ntsc", &util.VideoMetadata{VideoCodec: "h264", Width: 640, Height: 480, FPS: 29.97002997}, 899, true},
		{"short clip", &util.VideoMetadata{VideoCodec: "h264", Width: 640, Height: 480, FPS: 29.97}, 120, false},
		{"hd 720p", &util.VideoMetadata{VideoCodec: "h264", Width: 1280, Height: 720, FPS: 29.97}, 1200, false},
		{"hevc sd", &util.VideoMetadata{VideoCodec: "hevc", Width: 640, Height: 480, FPS: 29.97}, 1200, false},
		{"nil info", nil, 1200, false},
	}
	for _, tc := range cases {
		if got := prefersHLSTranscodeForSdNtsc(tc.info, tc.duration); got != tc.want {
			t.Errorf("%s: got %v, want %v", tc.name, got, tc.want)
		}
	}
}
