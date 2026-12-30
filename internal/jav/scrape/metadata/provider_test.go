package metadata

import "testing"

func TestPersistedProviderIdentities(t *testing.T) {
	for _, tc := range []struct {
		provider Provider
		id       int
		name     string
	}{
		{ProviderUnknown, 0, "unknown"},
		{ProviderJavBus, 1, "javbus"},
		{ProviderJavDatabase, 2, "javdatabase"},
		{ProviderUser, 3, "user"},
		{ProviderJavDB, 4, "javdb"},
		{ProviderAvmoo, 5, "avmoo"},
		{ProviderThePornDB, 6, "theporndb"},
		{ProviderJavModel, 7, "javmodel"},
		{ProviderAvsox, 8, "avsox"},
		{ProviderJavMenu, 9, "javmenu"},
		{ProviderMinnanoAV, 10, "minnanoav"},
		{ProviderManualScrape, 11, "manual_scrape"},
		{ProviderJavDBAPI, 12, "javdb-api"},
		{ProviderAVWiki, 13, "avwiki"},
		{ProviderAVBase, 14, "avbase"},
		{ProviderDMM, 15, "dmm"},
		{ProviderJav321, 16, "jav321"},
		{ProviderMgstage, 17, "mgstage"},
		{ProviderFreeJavBT, 18, "freejavbt"},
		{ProviderCaribbeancom, 19, "caribbeancom"},
		{Provider1Pondo, 20, "1pondo"},
		{Provider10Musume, 21, "10musume"},
		{ProviderHeyzo, 22, "heyzo"},
		{ProviderFaleno, 23, "faleno"},
		{ProviderAVDanyu, 24, "avdanyuwiki"},
		{ProviderJPHoo, 25, "jphoo"},
		{ProviderMachoAV, 26, "machoav"},
		{ProviderAirAV, 27, "airav"},
		{ProviderR18Dev, 28, "r18dev"},
		{ProviderAVChecker, 29, "avchecker"},
	} {
		if int(tc.provider) != tc.id || tc.provider.String() != tc.name || ParseProvider(tc.id) != tc.provider {
			t.Errorf("provider %s no longer matches persisted identity %d/%s", tc.provider, tc.id, tc.name)
		}
	}
	for _, id := range []int{-1, 100} {
		if ParseProvider(id) != ProviderUnknown {
			t.Errorf("unknown id %d accepted", id)
		}
	}
}
