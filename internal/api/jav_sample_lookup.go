package api

import (
	"context"

	"javboss/internal/jav/scrape"
	"javboss/internal/models"
)

// javSampleImageLookupForItem keeps dev's normal three-argument lookup for
// items without a known release date, and uses upstream v2.2.0's date-aware
// lookup when the stored JAV has one so stills from a same-code different
// release are rejected. It is a new helper so jav_api.go only gains lines.
func javSampleImageLookupForItem(item *models.Jav) javSampleImageLookupFunc {
	if item != nil && item.ReleaseUnix > 0 {
		return func(ctx context.Context, code string, provider scrape.Provider) (*scrape.JavInfo, error) {
			return scrape.LookupJavByCodeAndDate(ctx, code, provider, item.ReleaseUnix)
		}
	}
	return scrape.LookupJavByCode
}
