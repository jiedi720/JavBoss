package scrape

import (
	"javboss/internal/jav/scrape/metadata"
)

// Aliases keep the query API compatible with existing metadata consumers.
type Provider = metadata.Provider
type JavInfo = metadata.JavInfo
type ActressInfo = metadata.ActressInfo
type SampleImage = metadata.SampleImage
type JavBusGenreCategory = metadata.GenreCategory

const (
	ProviderUnknown      = metadata.ProviderUnknown
	ProviderJavBus       = metadata.ProviderJavBus
	ProviderJavDatabase  = metadata.ProviderJavDatabase
	ProviderUser         = metadata.ProviderUser
	ProviderJavDB        = metadata.ProviderJavDB
	ProviderAvmoo        = metadata.ProviderAvmoo
	ProviderThePornDB    = metadata.ProviderThePornDB
	ProviderJavModel     = metadata.ProviderJavModel
	ProviderAvsox        = metadata.ProviderAvsox
	ProviderJavMenu      = metadata.ProviderJavMenu
	ProviderMinnanoAV    = metadata.ProviderMinnanoAV
	ProviderManualScrape = metadata.ProviderManualScrape
	ProviderJPHoo        = metadata.ProviderJPHoo
	ProviderMachoAV      = metadata.ProviderMachoAV
	ProviderAirAV        = metadata.ProviderAirAV
	ProviderR18Dev       = metadata.ProviderR18Dev
	ProviderAVChecker    = metadata.ProviderAVChecker
	ProviderJavDBAPI     = metadata.ProviderJavDBAPI
	ProviderAVWiki       = metadata.ProviderAVWiki
	ProviderAVDanyu      = metadata.ProviderAVDanyu
	ProviderAVBase       = metadata.ProviderAVBase
	ProviderDMM          = metadata.ProviderDMM
	ProviderJav321       = metadata.ProviderJav321
	ProviderMgstage      = metadata.ProviderMgstage
	ProviderFreeJavBT    = metadata.ProviderFreeJavBT
	ProviderCaribbeancom = metadata.ProviderCaribbeancom
	Provider1Pondo       = metadata.Provider1Pondo
	Provider10Musume     = metadata.Provider10Musume
	ProviderHeyzo        = metadata.ProviderHeyzo
	ProviderFaleno       = metadata.ProviderFaleno
)

func ParseProvider(value int) Provider { return metadata.ParseProvider(value) }
