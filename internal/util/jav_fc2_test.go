package util

import "testing"

func TestNormalizeFC2Code(t *testing.T) {
	for _, tc := range []struct {
		in, want string
		ok       bool
	}{
		{"FC2-PPV-1234567", "FC2-PPV-1234567", true},
		{" fc2ppv1234567 ", "FC2-PPV-1234567", true},
		{"fc2-ppv_00123", "FC2-PPV-00123", true},
		{"FC2-PPV-1234567 extra", "", false},
		{"ABC-123", "", false},
	} {
		got, ok := NormalizeFC2Code(tc.in)
		if got != tc.want || ok != tc.ok {
			t.Errorf("NormalizeFC2Code(%q) = %q, %v; want %q, %v", tc.in, got, ok, tc.want, tc.ok)
		}
	}
}
