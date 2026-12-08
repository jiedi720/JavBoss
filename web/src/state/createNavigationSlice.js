export function createNavigationSlice({ set, get }) {
  return {
    waterfallModes: { video: false, jav: false, idol: false, studio: false, series: false },
    setWaterfallModes: (update) =>
      set((state) => ({ waterfallModes: update(state.waterfallModes) })),
    viewMode: 'video',
    javTab: 'list',
    clearLegacyDownloadTab: () => get().updateQuery({ javTab: 'list' }),
    setViewMode: (mode) => {
      if (mode !== 'video' && mode !== 'jav') return
      set({
        viewMode: mode,
        ...(mode === 'jav' ? { videoTempSort: '' } : { javTempSort: '', idolTempSort: '' }),
      })
    },
    setJavTab: (tab) => {
      if (
        tab !== 'list' &&
        tab !== 'idol' &&
        tab !== 'actor' &&
        tab !== 'studio' &&
        tab !== 'series' &&
        tab !== 'download'
      )
        return
      get().updateQuery({ javTab: tab, javTempSort: '', idolTempSort: '' })
    },
  }
}
