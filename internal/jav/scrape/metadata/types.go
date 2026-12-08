package metadata

// JavInfo holds basic metadata extracted from a JAV metadata provider.
type JavInfo struct {
	Title       string
	ZhTitle     string
	Description string
	Code        string
	Studio      string
	Series      string
	ReleaseUnix int64
	DurationMin int
	Tags        []string
	Actors      []string
	// MaleActors holds cast members the source explicitly marks as male. Sources
	// that do not expose gender leave it empty.
	MaleActors   []string
	CoverURL     string
	SampleImages []SampleImage
	IsUncensored *bool `json:",omitempty"`
	Provider     Provider
}

// ActressInfo describes actress profile fields returned by metadata providers.
type ActressInfo struct {
	RomanName    string
	JapaneseName string
	ChineseName  string
	HeightCM     int
	Bust         int
	Waist        int
	Hips         int
	BirthDate    int
	Cup          int
	// DebutYear / RetireYear come from the profile's AV出演期間 line; 0 means
	// unknown. RetireYear is only set once the site shows an end year.
	DebutYear  int
	RetireYear int
	ProfileURL string
	// Aliases holds former or alternate names reported by the provider. They are
	// only informational here; the caller decides whether to persist them.
	Aliases []string
}

// SampleImage contains the thumbnail and full-size URLs for a movie sample image.
type SampleImage struct {
	ThumbnailURL string `json:"thumbnail_url"`
	DetailURL    string `json:"detail_url"`
}

type GenreCategory struct {
	Name     string
	Category string
}
