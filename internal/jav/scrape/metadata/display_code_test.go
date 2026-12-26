package metadata

import "testing"

func TestDisplayCodeMakerPrefixes(t *testing.T) {
	cases := map[string]string{
		"NTK-262":    "300NTK-262",
		"ntk-262":    "300NTK-262",
		"300NTK-262": "300NTK-262",
		"LUXU-1310":  "259LUXU-1310",
		"JAC-123":    "390JAC-123",
		"MIUM-001":   "300MIUM-001",
		"ABP-123":    "ABP-123",
	}
	for input, want := range cases {
		if got := DisplayCode(input); got != want {
			t.Errorf("DisplayCode(%q) = %q, want %q", input, got, want)
		}
	}
	if prefix, ok := MakerPrefix("NTK"); !ok || prefix != "300" {
		t.Errorf("MakerPrefix(NTK) = %q, %v; want 300, true", prefix, ok)
	}
}
