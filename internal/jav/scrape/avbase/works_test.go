package avbase

import "testing"

func TestCodeKey(t *testing.T) {
	for _, tc := range []struct{ code, want string }{
		{"ABC-001", "ABC-1"},
		{"abc001", "ABC-1"},
		{"ABC0001", "ABC-1"},
		{"259LUXU-1906", "259LUXU-1906"},
		{"  ", ""},
	} {
		if got := codeKey(tc.code); got != tc.want {
			t.Errorf("codeKey(%q) = %q, want %q", tc.code, got, tc.want)
		}
	}
}

func searchHit(id, prefix string, products ...string) searchWork {
	hit := searchWork{WorkID: id, Prefix: prefix}
	for _, product := range products {
		hit.Products = append(hit.Products, searchProduct{ProductID: product})
	}
	return hit
}

func TestSelectSearchWork(t *testing.T) {
	target := codeKey("ABC-001")
	for _, tc := range []struct {
		name   string
		works  []searchWork
		wantID string
		wantOK bool
	}{
		{
			name:   "canonical wins over prefixed",
			works:  []searchWork{searchHit("abc001", "h_"), searchHit("ABC-001", "")},
			wantID: "ABC-001", wantOK: true,
		},
		{
			name:   "matching product id wins",
			works:  []searchWork{searchHit("ABC-001", ""), searchHit("abc001", "x", "ABC-001")},
			wantID: "abc001", wantOK: true,
		},
		{
			name:  "ambiguous equal hits",
			works: []searchWork{searchHit("ABC-001", "a"), searchHit("abc001", "b")},
		},
		{
			name:  "no match",
			works: []searchWork{searchHit("ABC-002", "")},
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, ok := selectSearchWork(tc.works, target)
			if ok != tc.wantOK || got.WorkID != tc.wantID {
				t.Fatalf("got %q ok=%v, want %q ok=%v", got.WorkID, ok, tc.wantID, tc.wantOK)
			}
		})
	}
}
