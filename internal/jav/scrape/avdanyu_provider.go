package scrape

import (
	"context"

	"javboss/internal/jav/scrape/avdanyu"
)

// SearchProbe is implemented by providers that can only answer "does this
// site know this name?" — male-actor indexes have no profile fields to verify.
type SearchProbe interface {
	ProbeSearch(ctx context.Context, keyword string) (bool, error)
}

// avdanyuProvider exposes AV男優まとめ as an actor lookup source in the data
// source panel. It reports whether the site listed any work for the sample
// actor; it is never used as a movie scrape source.
type avdanyuProvider struct {
	client *avdanyu.Client
}

func newAvdanyuProvider() *avdanyuProvider {
	return &avdanyuProvider{client: avdanyu.NewClient()}
}

func (p *avdanyuProvider) OriginURL() string { return "https://avdanyuwiki.com" }

func (p *avdanyuProvider) Available() bool { return avdanyu.Configured(p.client) }

func (p *avdanyuProvider) ProbeSearch(ctx context.Context, keyword string) (bool, error) {
	result, err := p.client.Lookup(ctx, keyword)
	if err != nil {
		return false, err
	}
	return result != nil && len(result.Works) > 0, nil
}
