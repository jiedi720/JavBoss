package scrape

import "testing"

func TestMgstagePrefixedCode(t *testing.T) {
	cases := map[string]string{
		"LUXU-1310":       "259LUXU-1310",
		"luxu-1310":       "259LUXU-1310",
		"LUXU_1310":       "259LUXU-1310",
		"JAC-123":         "390JAC-123",
		"NTK-262":         "300NTK-262",
		"ntk-262":         "300NTK-262",
		"NTK_262":         "300NTK-262",
		"300NTK-262":      "300NTK-262",
		"259LUXU-1310":    "259LUXU-1310",
		"390JAC-123":      "390JAC-123",
		"ABP-123":         "ABP-123",
		"FC2-PPV-1234567": "FC2-PPV-1234567",
	}
	for input, want := range cases {
		if got := mgstagePrefixedCode(input); got != want {
			t.Errorf("mgstagePrefixedCode(%q) = %q, want %q", input, got, want)
		}
	}
}

func TestCodeForSourceMgstageKeepsPrefix(t *testing.T) {
	if got := codeForSource(SourceMgstage, "LUXU-1310"); got != "259LUXU-1310" {
		t.Fatalf("mgstage code = %q, want 259LUXU-1310", got)
	}
	if got := codeForSource(SourceJavDB, "259LUXU-1310"); got != "LUXU-1310" {
		t.Fatalf("javdb code = %q, want LUXU-1310", got)
	}
	if got := codeForSource(SourceMgstage, "259LUXU-1310"); got != "259LUXU-1310" {
		t.Fatalf("mgstage prefixed code = %q, want unchanged", got)
	}
}
