package api

import (
	"context"
	"errors"
	"fmt"
	"math/rand"
	"slices"
	"strings"

	"javboss/internal/jav/scrape"
	"javboss/internal/models"
	"javboss/internal/util"
)

// lookupJavSampleImagesForRefresh is the refresh half of the upstream v2.2.0
// "stills" feature. The normal lookup keeps dev's fixed provider order; here
// we shuffle providers and skip a list identical to the one already stored,
// so clicking "refresh" can actually surface a different set of stills.
func lookupJavSampleImagesForRefresh(
	ctx context.Context,
	item *models.Jav,
	lookup javSampleImageLookupFunc,
	validateURL javSampleImageURLValidator,
) (models.JavSampleImages, error) {
	code := strings.TrimSpace(item.Code)
	if code == "" || lookup == nil {
		return models.JavSampleImages{}, nil
	}
	providers := []scrape.Provider{scrape.ProviderJavMenu, scrape.ProviderJavBus}
	// Upstream v2.2.0: FC2 stills come from JPHoo instead of the normal
	// JavMenu/JavBus pair. Normal codes keep dev's existing provider order.
	if fc2, ok := util.NormalizeFC2Code(code); ok {
		code = fc2
		providers = []scrape.Provider{scrape.ProviderJPHoo}
	}
	rand.Shuffle(len(providers), func(i, j int) { providers[i], providers[j] = providers[j], providers[i] })

	var lookupErrors []error
	for _, provider := range providers {
		info, err := lookup(ctx, code, provider)
		if err != nil {
			if !errors.Is(err, scrape.ErrNotFound) {
				lookupErrors = append(lookupErrors, fmt.Errorf("%s: %w", provider.String(), err))
			}
			continue
		}
		images := javSampleImagesToModel(info)
		if len(images) == 0 || slices.Equal(images, item.SampleImages) {
			continue
		}
		detailURL := lastJavSampleImageDetailURL(images)
		if detailURL == "" || validateURL == nil {
			continue
		}
		valid, err := validateURL(ctx, detailURL)
		if err != nil {
			lookupErrors = append(lookupErrors, fmt.Errorf("%s sample image validation: %w", provider.String(), err))
			continue
		}
		if !valid {
			continue
		}
		return images, nil
	}
	return models.JavSampleImages{}, errors.Join(lookupErrors...)
}
