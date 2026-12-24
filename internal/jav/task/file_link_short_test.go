package task

import "testing"

func TestIsCuttedVideoPath(t *testing.T) {
	cases := []struct {
		name string
		dir  string
		rel  string
		want bool
	}{
		{"direct cutted dir", "/host/volume3/G/Cutted", "abc.mp4", true},
		{"cutted subfolder", "/G/Cutted", "sub/abc.mp4", true},
		{"cutted under library root", "/volume3/G", "Cutted/abc.mp4", true},
		{"lowercase cutted subdir", "/volume3/G", "cutted/sub/abc.mp4", true},
		{"case insensitive dir", "/volume3/g/CUTTED", "abc.mp4", true},
		{"windows path", `D:\videos\Cutted`, `sub\abc.mp4`, true},
		{"ltx dir excluded", "/volume3/G/LTX", "abc.mp4", false},
		{"root non-cutted file", "/volume3/G", "SSIS-001.mp4", false},
		{"filename contains cutted but dir not", "/volume3/G", "cutted-preview.mp4", false},
		{"cuttedother dir not exact segment", "/volume3/G/CuttedOther", "abc.mp4", false},
		{"empty paths", "", "", false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := isCuttedVideoPath(tc.dir, tc.rel)
			if got != tc.want {
				t.Fatalf("isCuttedVideoPath(%q, %q) = %v, want %v", tc.dir, tc.rel, got, tc.want)
			}
		})
	}
}
