// 固定筛选的 UI 适配层：把界面用的 { field, value, label } 翻译成上游 pin key，
// 真正的状态是导航层的 pinnedFilters 查询字段（{ scope: { key: {field: value} } }）。

const LABEL_KEY = 'jb_pin_labels_v1'
const SCOPES = { video: 'video', jav: 'jav-list' }

const KEY_BY_FIELD = {
  javSearchTerm: 'jav-search',
  javPrefix: 'jav-prefix',
  javMovieType: 'jav-movie-type',
  javActorCounts: 'jav-actor-counts',
  javSoloOnly: 'jav-solo',
  favoriteGroupId: 'favorite-group',
}

function readLabels() {
  try {
    return JSON.parse(window.localStorage.getItem(LABEL_KEY) || '{}') || {}
  } catch {
    return {}
  }
}

function writeLabels(labels) {
  try {
    window.localStorage.setItem(LABEL_KEY, JSON.stringify(labels))
  } catch {
    /* 隐私模式忽略 */
  }
}

export function pinKeyFor(scope, pin) {
  if (!pin || !pin.field) return null
  const value = pin.value
  switch (pin.field) {
    case 'tagIds':
      return scope === 'video' ? `video-tag-${value}` : `jav-tag-${value}`
    case 'videoTagIds':
      return `video-tag-${value}`
    case 'idolIds':
      return `jav-idol-${value}`
    case 'studio':
    case 'javStudioId':
      return 'jav-studio'
    case 'series':
    case 'javSeriesId':
      return 'jav-series'
    default:
      return KEY_BY_FIELD[pin.field] || null
  }
}

export function createPinnedFilterBridge({ set, get }) {
  const refreshList = (scope) => {
    const load = scope === 'jav' ? get().loadJavs : get().loadVideos
    if (typeof load === 'function') load({ force: true })
  }
  return {
    pinLabels: {},
    togglePinnedFilter: (scope, pin) => {
      const key = pinKeyFor(scope, pin)
      if (!key || typeof get().toggleFilterPin !== 'function') return
      if (pin.label) {
        const labels = { ...readLabels(), [key]: pin.label }
        writeLabels(labels)
        set({ pinLabels: labels })
      }
      get().toggleFilterPin(key)
      refreshList(scope)
    },
    clearPinnedFilters: (scope) => {
      const navScope = SCOPES[scope]
      if (!navScope || typeof get().updateQuery !== 'function') return
      const pins = get().pinnedFilters || {}
      get().updateQuery({ pinnedFilters: { ...pins, [navScope]: {} } })
      refreshList(scope)
    },
  }
}

export function pinnedList(state, scope) {
  const pins = state?.pinnedFilters?.[SCOPES[scope]] || {}
  const labels = state?.pinLabels || readLabels()
  const fallback = (field, value) => {
    const name = {
      javSearchTerm: '搜索',
      javPrefix: '番号',
      javMovieType: '影片类型',
      javActorCounts: '女优数量',
      javSoloOnly: '单体作品',
      tagIds: '标签',
      idolIds: '女优',
      studio: '片商',
      series: '系列',
      favoriteGroupId: '收藏夹',
    }[field]
    if (!name) return ''
    return Array.isArray(value) ? `${name}: ${value.join('、')}` : `${name}: ${value}`
  }
  return Object.entries(pins).map(([key, values]) => {
    const field = Object.keys(values || {})[0] || ''
    const raw = field ? values[field] : ''
    const value = Array.isArray(raw) ? raw[0] : raw
    return { key, field, value, label: labels[key] || fallback(field, raw) }
  })
}
