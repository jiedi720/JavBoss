package util

import "strings"

// NormalizeFC2Code recognizes a complete FC2 PPV manual code (with or without
// separators) and returns its canonical FC2-PPV-<digits> form. It mirrors the
// upstream helper while reusing dev's existing extraction regex, so generic
// filename parsing is left untouched.
func NormalizeFC2Code(code string) (string, bool) {
	code = strings.TrimSpace(code)
	if m := fc2PPVCodeRe.FindStringSubmatch(code); m != nil && m[1] == "" && m[0] == code {
		return "FC2-PPV-" + m[2], true
	}
	if m := fc2BareCodeRe.FindStringSubmatch(code); m != nil && m[1] == "" && m[0] == code {
		return "FC2-PPV-" + m[2], true
	}
	return "", false
}
