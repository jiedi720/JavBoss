package util

import "testing"

func TestTmpPrefixedCode(t *testing.T) {
	cases := []string{
		"259LUXU-1906.mp4",
		"259LUXU-1906 [珠生さん34歳区役所職員]/259LUXU-1906.mp4",
		"390JAC-123.mp4",
		"SSIS-858.mp4",
	}
	for _, name := range cases {
		t.Logf("%s -> %v", name, ExtractCodeFromName(name))
	}
}
