package javdb

import (
	"strings"

	"javboss/internal/common"
	"javboss/internal/common/logging"
)

// sessionCookie holds the user supplied javdb.com cookie. javdb occasionally
// answers search with its login wall; a signed-in cookie keeps scraping working
// without waiting for the throttle to lift.
var sessionCookie string

// SetCookie stores (or clears) the cookie used for every javdb request.
func SetCookie(value string) {
	value = strings.TrimSpace(value)
	sessionCookie = value
	if value != "" {
		logging.Info("javdb: session cookie configured (length=%d)", len(value))
	} else {
		logging.Info("javdb: session cookie cleared")
	}
}

// Cookie returns the cookie configured through the settings API.
func Cookie() string { return sessionCookie }

// activeCookie resolves the cookie in use: settings first, then the optional
// JAVDB_COOKIE environment variable.
func activeCookie() string {
	if value := strings.TrimSpace(sessionCookie); value != "" {
		return value
	}
	if cfg := common.CurrentConfig(); cfg != nil {
		return strings.TrimSpace(cfg.JavDBCookie)
	}
	return ""
}
