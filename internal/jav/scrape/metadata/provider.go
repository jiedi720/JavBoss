package metadata

// Provider identifies where JAV metadata or tags came from.
type Provider int

// Values are persisted in the database; never renumber existing providers.
const (
	ProviderUnknown      Provider = 0
	ProviderJavBus       Provider = 1
	ProviderJavDatabase  Provider = 2
	ProviderUser         Provider = 3
	ProviderJavDB        Provider = 4
	ProviderAvmoo        Provider = 5
	ProviderThePornDB    Provider = 6
	ProviderJavModel     Provider = 7
	ProviderAvsox        Provider = 8
	ProviderJavMenu      Provider = 9
	ProviderMinnanoAV    Provider = 10
	ProviderManualScrape Provider = 11
	ProviderJavDBAPI     Provider = 12
	ProviderAVWiki       Provider = 13
	ProviderAVBase       Provider = 14
	ProviderDMM          Provider = 15
	ProviderJav321       Provider = 16
	ProviderMgstage      Provider = 17
	ProviderFreeJavBT    Provider = 18
	ProviderCaribbeancom Provider = 19
	Provider1Pondo       Provider = 20
	Provider10Musume     Provider = 21
	ProviderHeyzo        Provider = 22
	ProviderFaleno       Provider = 23
	// ProviderAVDanyu is a male-actor index; it is probed as an actor profile
	// source but never used as a movie scrape source.
	ProviderAVDanyu Provider = 24
	// ProviderJPHoo 是上游 v2.1.8 新增的数据源（有码作品演员补全）。
	ProviderJPHoo Provider = 25
	// ProviderMachoAV 是男优向的作品索引（macho-av.net），目前只取出演名单。
	ProviderMachoAV Provider = 26
	// ProviderAirAV 是上游 v2.2.1 新增的中文元数据源（airav.io）。
	ProviderAirAV Provider = 27
	// ProviderR18Dev 是上游 v2.2.1 新增的英文元数据源（r18.dev JSON）。
	ProviderR18Dev Provider = 28
	// ProviderAVChecker 是 av-checker.com 的共演/男优数据源。
	ProviderAVChecker Provider = 29
)

func (p Provider) String() string {
	switch p {
	case ProviderJavBus:
		return "javbus"
	case ProviderJavDatabase:
		return "javdatabase"
	case ProviderUser:
		return "user"
	case ProviderJavDBAPI:
		return "javdb-api"
	case ProviderJavDB:
		return "javdb"
	case ProviderAvmoo:
		return "avmoo"
	case ProviderThePornDB:
		return "theporndb"
	case ProviderJavModel:
		return "javmodel"
	case ProviderAvsox:
		return "avsox"
	case ProviderJavMenu:
		return "javmenu"
	case ProviderAVWiki:
		return "avwiki"
	case ProviderAVBase:
		return "avbase"
	case ProviderAVDanyu:
		return "avdanyuwiki"
	case ProviderDMM:
		return "dmm"
	case ProviderJav321:
		return "jav321"
	case ProviderMgstage:
		return "mgstage"
	case ProviderFreeJavBT:
		return "freejavbt"
	case ProviderCaribbeancom:
		return "caribbeancom"
	case Provider1Pondo:
		return "1pondo"
	case Provider10Musume:
		return "10musume"
	case ProviderHeyzo:
		return "heyzo"
	case ProviderFaleno:
		return "faleno"
	case ProviderMinnanoAV:
		return "minnanoav"
	case ProviderJPHoo:
		return "jphoo"
	case ProviderMachoAV:
		return "machoav"
	case ProviderAirAV:
		return "airav"
	case ProviderR18Dev:
		return "r18dev"
	case ProviderAVChecker:
		return "avchecker"
	case ProviderManualScrape:
		return "manual_scrape"
	default:
		return "unknown"
	}
}

// ParseProvider converts a persisted numeric provider to a known enum.
func ParseProvider(value int) Provider {
	p := Provider(value)
	switch p {
	case ProviderJavBus, ProviderJavDatabase, ProviderUser, ProviderJavDB, ProviderAvmoo, ProviderThePornDB, ProviderJavModel, ProviderAvsox, ProviderJavMenu, ProviderMinnanoAV, ProviderManualScrape, ProviderJavDBAPI, ProviderAVWiki, ProviderAVBase, ProviderDMM, ProviderJav321, ProviderMgstage, ProviderFreeJavBT, ProviderCaribbeancom, Provider1Pondo, Provider10Musume, ProviderHeyzo, ProviderFaleno, ProviderAVDanyu, ProviderJPHoo, ProviderMachoAV, ProviderAirAV, ProviderR18Dev, ProviderAVChecker:
		return p
	default:
		return ProviderUnknown
	}
}
