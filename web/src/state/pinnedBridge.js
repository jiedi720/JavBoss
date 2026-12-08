// 固定筛选（pins）适配层。
// 真正的状态由导航层的 pinnedFilters 查询字段承载（形状：{ scope: { key: {field: value} } }），
// 这里只负责把 UI 用的 { field, value, label } 描述翻译成上游的 pin key，并保留展示用的 label。

const LABEL_KEY = 'jb_pin_labels_v1'
const SCOPES = { video: 'video', jav: 'jav-list' }

function readLabels() {
  try {
    const raw = window.localStorage.getItem(LABEL_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? parsed : {}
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
    case 'favoriteGroupId':
      return 'favorite-group'
    default:
      return null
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
      if (!navScope) return
      const pins = get().pinnedFilters || {}
      if (typeof get().updateQuery === 'function') {
        get().updateQuery({ pinnedFilters: { ...pins, [navScope]: {} } })
        refreshList(scope)
      }
    },
  }
}

export function pinnedList(state, scope) {
  const pins = state?.pinnedFilters?.[SCOPES[scope]] || {}
  const labels = state?.pinLabels || readLabels()
  return Object.entries(pins).map(([key, values]) => {
    const field = Object.keys(values || {})[0] || ''
    const value = field ? values[field] : ''
    return { key, field, value: Array.isArray(value) ? value[0] : value, label: labels[key] || '' }
  })
}
