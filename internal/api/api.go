package api

import (
	"net/http"

	"javboss/internal/models"
	"javboss/internal/update"

	"github.com/gin-gonic/gin"
)

// RegisterRoutes wires handlers onto the provided router.
func RegisterRoutes(router gin.IRoutes) {
	// Update status/check/install have no query parameters. Installation uses the
	// official release selected by the server and requires normal session auth.
	for _, route := range []struct{ method, path string }{
		{http.MethodGet, "/system/update"},
		{http.MethodPost, "/system/update/check"},
		{http.MethodPost, "/system/update/install"},
	} {
		router.Handle(route.method, route.path, func(c *gin.Context) { update.ServeHTTP(c.Writer, c.Request, "/system/update") })
	}
	router.GET("/auth/extension-tokens", listExtensionTokens)
	router.POST("/auth/extension-tokens", createExtensionToken)
	router.POST("/auth/extension-tokens/:id/rotate", rotateExtensionToken)
	router.DELETE("/auth/extension-tokens/:id", deleteExtensionToken)
	router.GET("/config", getConfig)
	router.GET("/jav-filter-presets", getJavFilterPresets)
	router.PUT("/jav-filter-presets", updateJavFilterPresets)
	router.PATCH("/config", updateConfig)
	router.GET("/system/resources", getResources)
	router.GET("/tools", getTools)
	router.POST("/tools/ffmpeg/download", downloadFFmpeg)
	router.GET("/videos", listVideos)
	router.GET("/videos/directories", listVideoDirectories)
	router.GET("/videos/watched-time", getWatchedTime)
	router.GET("/videos/watched-time/events", streamWatchedTime)
	scrapeRoutes(router)
	router.GET("/videos/screenshots", listVideosScreenshots)
	router.GET("/videos/:id", getVideo)
	router.GET("/videos/:id/streams", getVideoStreams)
	router.POST("/videos/:id/subtitles/resolve", resolveSubtitle)
	router.GET("/videos/:id/subtitle-settings", videoSubtitleSettings)
	router.PATCH("/videos/:id/subtitle-settings", videoSubtitleSettings)
	router.GET("/videos/:id/stream", streamVideo)
	router.HEAD("/videos/:id/stream", streamVideo)
	router.GET("/videos/:id/stream.m3u8", streamHLSManifest)
	router.GET("/videos/:id/stream.m3u8/:segment", streamHLSSegment)
	router.GET("/videos/:id/thumbnail", getThumbnail)
	router.GET("/videos/:id/preview", getVideoPreview)
	router.PUT("/videos/:id/cover", updateVideoCover)
	router.DELETE("/videos/:id/cover", resetVideoCover)
	router.GET("/videos/:id/screenshots", listVideoScreenshots)
	router.POST("/videos/:id/screenshots", createVideoScreenshot)
	router.GET("/videos/:id/screenshots/:name", getVideoScreenshot)
	router.PUT("/videos/:id/screenshots/:name", uploadVideoScreenshot)
	router.PATCH("/videos/:id/favorite-rating", updateVideoFavoriteRating)
	router.PATCH("/videos/:id/jav-scrape", updateVideoJavScrapeSettings)
	router.GET("/videos/:id/jav-scrape/possible-codes", getVideoJavScrapePossibleCodes)
	router.GET("/videos/:id/jav-scrape/lookup", lookupVideoJavScrape)
	router.POST("/videos/:id/jav-scrape/link", linkVideoExistingJav)
	router.POST("/videos/:id/jav-scrape/manual", manualVideoJavScrape)
	router.DELETE("/videos/:id/screenshots/:name", deleteVideoScreenshot)
	router.PATCH("/videos/:id/locations/:location_id", renameVideoLocation)
	router.DELETE("/videos/:id/locations/:location_id", deleteVideoLocation)
	router.POST("/videos/:id/play", incrementVideoPlayCount)
	router.POST("/videos/:id/playback-sessions", createPlaybackSession)
	router.PUT("/videos/:id/playback-sessions/:session_id", reportPlaybackSession)
	router.POST("/watch-time/reset", resetWatchedTime)
	router.POST("/videos/play", playVideoFile)
	router.POST("/videos/playlist", playVideoPlaylist)
	router.POST("/videos/open", openVideoFile)
	router.POST("/videos/reveal", revealVideoLocation)

	router.GET("/directories", listDirectories)
	router.POST("/directories", createDirectory)
	router.PUT("/directories/order", reorderDirectoryList)
	router.GET("/directories/browse", browseDirectories)
	router.POST("/directories/:id/process", processDirectory)
	router.POST("/directories/:id/scan", scanDirectory)
	router.POST("/directories/:id/scan/stop", stopDirectoryScan)
	router.POST("/directories/:id/cleanup/preview", previewDirectoryCleanup)
	router.POST("/directories/:id/cleanup", cleanDirectoryFiles)
	router.GET("/directories/:id/duplicates", findDirectoryDuplicates)
	router.PATCH("/directories/:id", updateDirectory)
	router.GET("/tags", listTags)
	router.POST("/tags", createTag)
	router.GET("/tags/categories", listTagCategories)
	router.POST("/tags/categories", createTagCategory)
	router.PUT("/tags/categories/order", reorderTagCategories)
	router.PATCH("/tags/categories/:id", renameTagCategory)
	router.DELETE("/tags/categories/:id", deleteTagCategory)
	router.POST("/tags/category", assignTagsCategory)
	router.PATCH("/tags/:id", renameTag)
	router.DELETE("/tags/:id", deleteTag)
	router.POST("/tags/batch_delete", deleteTagsBatch)
	router.POST("/videos/tags/add", addTagsToVideos)
	router.POST("/videos/tags/remove", removeTagsFromVideos)
	router.POST("/videos/tags/replace", replaceTagsForVideos)
	router.GET("/jav", searchJav)
	router.GET("/jav/video-duplicates", listJavVideoDuplicates)
	router.POST("/jav/video-duplicates/delete", deleteJavVideo)
	router.POST("/jav/video-duplicates/tag", tagDuplicateWorks)
	router.GET("/jav/providers", listAvailabilityProviders)
	router.GET("/jav/avdanyu/lookup", lookupAvdanyuActors)
	router.PUT("/jav/providers/:provider/base_url", updateProviderBaseURL)
	router.POST("/jav/providers/:provider/availability", checkProviderAvailability)
	router.POST("/jav/providers/:provider/connectivity", checkProviderAvailability) // Legacy route, same availability check.
	router.GET("/jav/filter-options", listJavFilterOptions)
	router.GET("/jav/tag-options", listJavTagFilterOptions)
	router.GET("/jav/deleted-records", listJavDeletedRecords)
	router.GET("/jav/maintenance/1star-cleanup/status", getOneStarCleanupStatus)
	router.POST("/jav/maintenance/1star-cleanup/trigger", triggerOneStarCleanup)
	router.GET("/jav/maintenance/1star-cleanup/preview", previewOneStarCleanup)
	router.POST("/jav/favorite-groups/ltxlib-sync/result", recordJavFavoriteLtxlibSyncResult)
	router.GET("/jav/avsox-redirect", redirectJavAvsox)
	router.GET("/jav/dmm-redirect", redirectJavDMM)
	router.POST("/jav/javdb-cookie/test", testJavDBCookie)
	router.GET("/jav/mgstage-redirect", redirectJavMgstage)
	router.GET("/jav/featured-moments", handleJavFeaturedMoments)
	router.GET("/jav/javdb-url", getJavJavDBURL)
	router.GET("/jav/prefixes", listJavPrefixes)
	router.GET("/jav/tags", listJavTags)
	router.GET("/jav/tag-categories", listJavTagCategories)
	router.POST("/jav/tag-categories", createJavTagCategory)
	router.PUT("/jav/tag-categories/order", reorderJavTagCategories)
	router.PATCH("/jav/tag-categories/:id", renameJavTagCategory)
	router.DELETE("/jav/tag-categories/:id", deleteJavTagCategory)
	router.GET("/jav/studios", listJavStudios)
	router.GET("/jav/studios/options", listJavStudioOptions)
	router.GET("/jav/studios/javdb-url", getJavStudioJavDBURL)
	router.POST("/jav/studios/merge", mergeJavStudios)
	router.POST("/jav/studios/rebuild", rebuildJavStudios)
	router.PATCH("/jav/studios/:id", updateJavStudio)
	router.GET("/jav/studios/:id", getJavStudio)
	router.GET("/jav/series", listJavSeries)
	router.GET("/jav/series/options", listJavSeriesOptions)
	router.GET("/jav/series/javdb-url", getJavSeriesJavDBURL)
	router.GET("/jav/series/:id", getJavSeries)
	router.PATCH("/jav/series/:id", updateJavSeriesTranslation)
	router.POST("/jav/series/:id/name-translation", func(c *gin.Context) {
		translateText(c, javSeriesDomain)
	})
	router.POST("/jav/series-translation/items", func(c *gin.Context) {
		translateTexts(c, javSeriesDomain)
	})
	router.GET("/jav/series-translation/batch/preview", func(c *gin.Context) {
		previewTranslationBatch(c, javSeriesDomain)
	})
	router.GET("/jav/series-translation/batch", func(c *gin.Context) {
		getTranslationBatch(c, javSeriesDomain)
	})
	router.POST("/jav/series-translation/batch", func(c *gin.Context) {
		startTranslationBatch(c, javSeriesDomain)
	})
	router.DELETE("/jav/series-translation/batch", func(c *gin.Context) {
		stopTranslationBatch(c, javSeriesDomain)
	})
	router.GET("/downloader/settings", getDownloaderSettings)
	router.PUT("/downloader/settings", updateDownloaderSettings)
	router.PUT("/downloader/clouddrive2", updateCloudDrive2Settings)
	router.GET("/downloader/clouddrive2/token", getCloudDrive2Token)
	router.POST("/downloader/clouddrive2/test", testCloudDrive2)
	router.GET("/downloads", listDownloadJobs)
	router.POST("/downloads", createDownloadJob)
	router.POST("/downloads/:id/retry", retryDownloadJob)
	router.POST("/downloads/:id/cancel", cancelDownloadJob)
	router.POST("/downloads/:id/reveal", revealDownloadLocation)
	router.DELETE("/downloads/:id", deleteDownloadJob)
	router.POST("/jav/items/:id/sample-images", resolveJavSampleImages)
	router.POST("/jav/title-translation/models", listTitleTranslationModels)
	router.POST("/jav/title-translation/test", testTitleTranslation)
	router.POST("/jav/title-translation/test-models", testTitleTranslationModels)
	router.GET("/jav/title-translation/batch/preview", previewTitleTranslationBatch)
	router.DELETE("/jav/title-translation/batch", stopTitleTranslationBatch)
	router.POST("/jav/title-translation/batch", startTitleTranslationBatch)
	router.GET("/jav/title-translation/batch", getTitleTranslationBatch)
	router.POST("/jav/items/:id/title-translation", translateJavTitle)
	router.POST("/jav/items/:id/description-translation", translateJavDescription)
	router.GET("/jav/description-translations/pending", listPendingJavDescriptions)
	router.GET("/jav/description-translations/missing", listMissingJavDescriptions)
	router.POST("/jav/bulk-rescrape/stream", bulkRescrapeJav)
	router.POST("/jav/title-translation/items", translateJavTitles)
	router.GET("/jav/items/:id/sample-images/:index/:variant", getJavSampleImage)
	router.GET("/jav/items/:id", getJavItem)
	router.GET("/jav/history", listJavWatchHistory)
	router.GET("/jav/actress-blacklist", getActressBlacklist)
	router.GET("/jav/items/:id/field-locks", listJavFieldLocks)
	router.PUT("/jav/items/:id/field-locks/:field", setJavFieldLock)
	// Rescrape preview and apply for the detail page.
	router.POST("/jav/items/:id/rescrape", rescrapeJav)
	router.POST("/jav/items/:id/rescrape/stream", rescrapeJavStream)
	router.GET("/jav/items/:id/rescrape/snapshots", listRescrapeSnapshots)
	router.GET("/jav/items/:id/rescrape/snapshots/:snapshotId", getRescrapeSnapshot)
	router.POST("/jav/items/:id/rescrape/snapshots/:snapshotId/apply", applyRescrapeSnapshot)
	router.GET("/jav/stats/watch-trend", getJavWatchTrend)
	router.GET("/jav/stats/watch-calendar", getJavWatchCalendar)
	router.GET("/jav/stats/watch-day", getJavWatchDay)
	router.GET("/jav/watch-sessions", getJavWatchSessions)
	router.GET("/jav/stats/watch-time-activity", getJavWatchTimeActivity)
	router.GET("/jav/stats/watch-ranking", getJavWatchRanking)
	router.GET("/jav/stats/idol-watch-ranking", getJavIdolWatchRanking)
	router.POST("/jav/items/:id/rescrape/apply", applyRescrapeJav)
	router.POST("/jav/items/:id/rescrape/apply-field", applyRescrapeField)
	router.PUT("/jav/items/:id", updateJavItem)
	router.PATCH("/jav/items/:id/orgasm", bumpJavOrgasm)
	router.DELETE("/jav/items/:id/videos", deleteJavVideos)
	router.POST("/jav/tags", createJavTag)
	router.POST("/jav/tags/scraped", createJavScrapedTag)
	router.POST("/jav/tags/organize", organizeJavTags)
	router.POST("/jav/tags/category", assignJavTagsCategory)
	router.PATCH("/jav/tags/:id", renameJavTag)
	router.PATCH("/jav/tags/:id/favorite", setJavTagFavorite)
	router.DELETE("/jav/tags/:id", deleteJavTag)
	router.POST("/jav/tags/batch_delete", deleteJavTagsBatch)
	router.POST("/jav/tags/add", addJavTagsToItems)
	router.POST("/jav/tags/remove", removeJavTagsFromItems)
	router.POST("/jav/tags/order", reorderJavTags)
	router.POST("/jav/tags/color", setJavTagsColor)
	router.GET("/jav/scrape-priority/snapshots", listScrapePrioritySnapshots)
	router.POST("/jav/scrape-priority/snapshots", createScrapePrioritySnapshot)
	router.POST("/jav/scrape-priority/snapshots/:id/restore", restoreScrapePrioritySnapshot)
	router.DELETE("/jav/scrape-priority/snapshots/:id", deleteScrapePrioritySnapshot)
	router.GET("/jav/ltxlib/pending", listLtxlibPending)
	router.POST("/jav/ltxlib/coverage", saveLtxlibCoverage)
	router.GET("/jav/ltxlib/stats", getLtxlibStats)
	router.GET("/jav/tags/snapshots", listJavTagSnapshots)
	router.POST("/jav/tags/snapshots", createJavTagSnapshot)
	router.POST("/jav/tags/snapshots/:id/restore", restoreJavTagSnapshot)
	router.DELETE("/jav/tags/snapshots/:id", deleteJavTagSnapshot)
	router.POST("/jav/tags/merge", mergeJavTags)
	router.GET("/jav/tags/merge-logs", listJavTagMergeLogs)
	router.POST("/jav/tags/merge/undo", undoJavTagMerge)
	router.GET("/jav/tags/aliases", listJavTagAliases)
	router.POST("/jav/tags/aliases", addJavTagAliases)
	router.DELETE("/jav/tags/aliases/:id", deleteJavTagAlias)
	router.POST("/jav/tags/replace", replaceJavTagsForItems)
	router.GET("/jav/:code/cover", getJavCover)
	router.PUT("/jav/:code/cover", updateJavCover)
	registerJavFavoriteRoutes(router, "jav", dbFavoriteEntityJav)
	registerJavFavoriteRoutes(router, "idol", dbFavoriteEntityIdol)
	registerJavFavoriteRoutes(router, "studio", dbFavoriteEntityStudio)
	registerJavFavoriteRoutes(router, "series", dbFavoriteEntitySeries)
	registerVideoFavoriteRoutes(router)
	router.GET("/jav/idols", listJavIdols)
	router.GET("/jav/idols/removed", listJavRemovedIdols)
	router.POST("/jav/idols", createJavIdol)
	router.GET("/jav/idols/options", listJavIdolOptions)
	router.GET("/jav/idols/sidebar", listJavIdolSidebar)
	router.GET("/jav/idols/resolve", resolveJavIdols)
	router.GET("/jav/idols/javdb-url", getJavIdolJavDBURL)
	router.POST("/jav/idols/merge", mergeJavIdols)
	router.PATCH("/jav/idols/:id", updateJavIdol)
	router.GET("/jav/idols/:id/cover-options", listJavIdolCoverOptions)
	router.GET("/jav/idols/:id/avatar", getJavIdolAvatar)
	router.PUT("/jav/idols/:id/cover", updateJavIdolCover)
	router.PUT("/jav/idols/:id/cover/upload", uploadJavIdolCover)
	router.PUT("/jav/idols/:id/cover/url", updateJavIdolCoverURL)
	router.GET("/jav/idols/:id", getJavIdol)
	router.DELETE("/jav/idols/:id", deleteJavIdol)

	// Actress lookup by work code and profile fill. The lookup reads the credit
	// list of the work page; the fill writes a scraped profile onto an idol.
	router.GET("/jav/actress-lookup", lookupJavActressesByCode)
	router.GET("/jav/actress-profile", getJavActressProfile)
	router.POST("/jav/actress-fill", fillJavActressProfile)
	router.POST("/jav/actress-career", updateJavActressCareer)

	// Male actors share the jav_idol table and the same handlers, but are
	// addressed through dedicated routes so a female endpoint can never create,
	// list, edit or delete a male actor by accident.
	maleActor := withActorGender(models.ActorGenderMale)
	router.GET("/jav/actors", maleActor, listJavIdols)
	router.POST("/jav/actors", maleActor, createJavIdol)
	router.GET("/jav/actors/options", maleActor, listJavIdolOptions)
	router.GET("/jav/edit-options", getJavEditOptions)
	router.GET("/jav/actors/resolve", maleActor, resolveJavIdols)
	router.POST("/jav/actors/merge", maleActor, mergeJavIdols)
	router.PATCH("/jav/actors/:id", maleActor, updateJavIdol)
	router.DELETE("/jav/actors/:id", maleActor, deleteJavIdol)
	router.GET("/jav/actors/:id/cover-options", maleActor, listJavIdolCoverOptions)
	router.PUT("/jav/actors/:id/cover", maleActor, updateJavIdolCover)
	router.PUT("/jav/actors/:id/cover/upload", maleActor, uploadJavIdolCover)
	router.PUT("/jav/actors/:id/cover/url", maleActor, updateJavIdolCoverURL)
	router.GET("/jav/actors/:id", maleActor, getJavIdol)
}

const (
	dbFavoriteEntityJav    = "jav"
	dbFavoriteEntityIdol   = "idol"
	dbFavoriteEntityStudio = "studio"
	dbFavoriteEntitySeries = "series"
	dbFavoriteEntityVideo  = "video"
)

func registerJavFavoriteRoutes(router gin.IRoutes, routeEntity string, dbEntity string) {
	base := "/jav/" + routeEntity + "-favorite-groups"
	router.GET(base, listJavFavoriteGroupsFor(dbEntity))
	router.POST(base, createJavFavoriteGroupFor(dbEntity))
	router.PUT(base+"/order", reorderJavFavoriteGroupsFor(dbEntity))
	router.PATCH(base+"/:id", renameJavFavoriteGroupFor(dbEntity))
	router.DELETE(base+"/:id", deleteJavFavoriteGroupFor(dbEntity))
	router.GET(base+"/:id/items", listJavFavoriteGroupItemsFor(dbEntity))
	router.PUT(base+"/:id/item-order", reorderJavFavoriteGroupItemsFor(dbEntity))
	router.POST(base+"/:id/items/remove", removeJavFavoriteGroupItemsFor(dbEntity))
	if routeEntity == "jav" || routeEntity == "idol" {
		router.POST(base+"/:id/ltxlib-sync", triggerJavFavoriteLtxlibSyncFor(dbEntity))
		router.GET(base+"/:id/ltxlib-sync", getJavFavoriteLtxlibSyncStatusFor(dbEntity))
	}
	if routeEntity == "idol" {
		// 女优收藏夹没有独立片单，所有收藏女优共用一张全局片单。
		router.POST(base+"/ltxlib-sync-all", triggerJavFavoriteIdolsLtxlibSync)
		router.GET(base+"/ltxlib-sync-all", getJavFavoriteIdolsLtxlibSyncStatus)
	}
	if routeEntity == "jav" {
		router.GET("/jav/items/:id/favorite-groups", listJavFavoriteGroupIDsFor(dbEntity))
		router.PUT("/jav/items/:id/favorite-groups", replaceJavFavoriteGroupsFor(dbEntity))
		router.POST("/jav/items/favorite-groups/add", addJavsToFavoriteGroups)
		return
	}
	if routeEntity == "series" {
		router.GET("/jav/series/:id/favorite-groups", listJavFavoriteGroupIDsFor(dbEntity))
		router.PUT("/jav/series/:id/favorite-groups", replaceJavFavoriteGroupsFor(dbEntity))
		return
	}
	router.GET("/jav/"+routeEntity+"s/:id/favorite-groups", listJavFavoriteGroupIDsFor(dbEntity))
	router.PUT("/jav/"+routeEntity+"s/:id/favorite-groups", replaceJavFavoriteGroupsFor(dbEntity))
}

// registerVideoFavoriteRoutes exposes the same favourite-group API shape for
// videos. Groups live under entity_type=video, so they never mix with the JAV,
// actor, studio or series groups.
func registerVideoFavoriteRoutes(router gin.IRoutes) {
	const base = "/jav/video-favorite-groups"
	router.GET(base, listJavFavoriteGroupsFor(dbFavoriteEntityVideo))
	router.POST(base, createJavFavoriteGroupFor(dbFavoriteEntityVideo))
	router.PUT(base+"/order", reorderJavFavoriteGroupsFor(dbFavoriteEntityVideo))
	router.PATCH(base+"/:id", renameJavFavoriteGroupFor(dbFavoriteEntityVideo))
	router.DELETE(base+"/:id", deleteJavFavoriteGroupFor(dbFavoriteEntityVideo))
	router.GET(base+"/:id/items", listJavFavoriteGroupItemsFor(dbFavoriteEntityVideo))
	router.PUT(base+"/:id/item-order", reorderJavFavoriteGroupItemsFor(dbFavoriteEntityVideo))
	router.POST(base+"/:id/items/remove", removeJavFavoriteGroupItemsFor(dbFavoriteEntityVideo))
	router.GET("/jav/videos/:id/favorite-groups", listJavFavoriteGroupIDsFor(dbFavoriteEntityVideo))
	router.PUT("/jav/videos/:id/favorite-groups", replaceJavFavoriteGroupsFor(dbFavoriteEntityVideo))
}

func handleHealth(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"status": "ok"})
}
