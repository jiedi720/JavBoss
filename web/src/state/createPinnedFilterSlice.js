// 固定筛选（pins）：形状与上游 v2.1.8 对齐 —— { scope: { key: { field: value } } }
// scope: video | jav；key 例：jav-tag-12 / jav-idol-3 / jav-studio / favorite-group
// UI 仍用 { field, value, label } 描述，label 只用于展示，不写进请求。

const STORAGE_KEY = 'jb_pinned_filters_v2'
const SCOPES = ['video', 'jav']
const ADDITIVE = new Set(['tagIds', 'idolIds', 'videoTagIds'])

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
    case 'favoriteGroupId':
      return 'favorite-group'
    case 'javSearchTerm':
      return 'jav-search'
    case 'javPrefix':
      return 'jav-prefix'
    case 'javMovieType':
      return 'jav-movie-type'
    case 'javActorCounts':
      return 'jav-actor-counts'
    case 'javSoloOnly':
      return 'jav-solo'
    default:
      return null
  }
}

function emptyPins() {
  return Object.fromEntries(SCOPES.map((scope) => [scope, {}]))
}

function loadPersisted() {
  const pins = emptyPins()
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return pins
    const parsed = JSON.parse(raw) || {}
    for (const scope of SCOPES) {
      const group = parsed[scope]
      if (group && typeof group === 'object') pins[scope] = group
    }
  } catch {
    /* 忽略损坏数据 */
  }
  return pins
}

function persist(pins, labels) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pins))
    window.localStorage.setItem(`${STORAGE_KEY}_labels`, JSON.stringify(labels || {}))
  } catch {
    /* 隐私模式忽略 */
  }
}

function loadLabels() {
  try {
    return JSON.parse(window.localStorage.getItem(`${STORAGE_KEY}_labels`) || '{}') || {}
  } catch {
    return {}
  }
}

export function createPinnedFilterSlice({ set, get }) {
  const refreshList = (scope) => {
    const load = scope === 'jav' ? get().loadJavs : get().loadVideos
    if (typeof load === 'function') load({ force: true })
  }

  return {
    pinnedFilters: loadPersisted(),
    pinLabels: loadLabels(),

    togglePinnedFilter: (scope, pin) => {
      if (!SCOPES.includes(scope)) return
      const key = pinKeyFor(scope, pin)
      if (!key) return
      const current = { ...(get().pinnedFilters?.[scope] || {}) }
      const labels = { ...(get().pinLabels || {}) }
      if (current[key]) {
        delete current[key]
        delete labels[key]
      } else {
        const value = pin.value
        current[key] = { [pin.field]: ADDITIVE.has(pin.field) ? [value] : value }
        if (pin.label) labels[key] = pin.label
      }
      const pinnedFilters = { ...get().pinnedFilters, [scope]: current }
      persist(pinnedFilters, labels)
      set({ pinnedFilters, pinLabels: labels })
      refreshList(scope)
    },

    clearPinnedFilters: (scope) => {
      if (!SCOPES.includes(scope)) return
      const pinnedFilters = { ...get().pinnedFilters, [scope]: {} }
      const labels = { ...(get().pinLabels || {}) }
      for (const key of Object.keys(pinnedFilters[scope])) delete labels[key]
      persist(pinnedFilters, labels)
      set({ pinnedFilters, pinLabels: labels })
      refreshList(scope)
    },
  }
}

export function pinnedList(state, scope) {
  const group = state?.pinnedFilters?.[scope] || {}
  const labels = state?.pinLabels || {}
  return Object.entries(group).map(([key, values]) => {
    const field = Object.keys(values || {})[0] || ''
    const raw = field ? values[field] : ''
    return {
      key,
      field,
      value: Array.isArray(raw) ? raw[0] : raw,
      label: labels[key] || '',
    }
  })
}
