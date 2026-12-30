package api

import "testing"

func TestParseDirectByteRange(t *testing.T) {
	const size = 149379674
	const cap = maxDirectStreamChunk
	cases := []struct {
		header    string
		wantStart int64
		wantEnd   int64
		wantErr   bool
	}{
		{"bytes=0-", 0, cap - 1, false},
		{"bytes=1-3", 1, 3, false},
		{"bytes=50000000-", 50000000, 50000000 + cap - 1, false},
		{"bytes=1000-9000000", 1000, 1000 + cap - 1, false},
		{"bytes=-1000", size - 1000, size - 1, false},
		{"bytes=-9000000", size - cap, size - 1, false},
		{"bytes=0-1,2-3", 0, 0, true},
		{"bytes=999999999-", 0, 0, true},
		{"items=0-1", 0, 0, true},
	}
	for _, tc := range cases {
		start, end, err := parseDirectByteRange(tc.header, size)
		if (err != nil) != tc.wantErr {
			t.Errorf("%s: err=%v wantErr=%v", tc.header, err, tc.wantErr)
			continue
		}
		if !tc.wantErr && (start != tc.wantStart || end != tc.wantEnd) {
			t.Errorf("%s: got %d-%d, want %d-%d", tc.header, start, end, tc.wantStart, tc.wantEnd)
		}
	}
}
