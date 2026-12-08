// 固定的筛选条件（pins）：作为独立切片挂在 store 上，不参与导航/筛选逻辑本身。
// 条目的形状：{ field, value, label }
//   field: tagIds | idolIds | studio | series | favoriteGroupId
//   value: 数值 id（studio/series 也存 id）
//   label: 展示用的名字

const STORAGE_KEY = 'jb_pinned_filters_v1'

export const PIN_SCOPES = ['video', 'jav']

function loadPersisted() {
  const empty = Object.fromEntries(PIN_SCOPES.map((scope) => [scope, []]))
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return empty
    const parsed = JSON.parse(raw)
    for (const scope of PIN_SCOPES) {
      const list = Array.isArray(parsed?.[scope]) ? parsed[scope] : []
      empty[scope] = list.filter((pin) => pin && pin.field && pin.value !== undefined)
    }
  } catch {
    /* 存储损坏就当没有 */
  }
  return empty
}

function persist(pinnedFilters) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pinnedFilters))
  } catch {
    /* 隐私模式下写不了，忽略 */
  }
}

function samePin(a, b) {
  return a.field === b.field && String(a.value) === String(b.value)
}

export function createPinnedFilterSlice({ set, get }) {
  // 固定项变化后立刻重拉当前列表，不用等用户滚动或刷新。
  const refreshList = (scope) => {
    const load = scope === 'jav' ? get().loadJavs : get().loadVideos
    if (typeof load === 'function') load({ force: true })
  }

  return {
    pinnedFilters: loadPersisted(),

    togglePinnedFilter: (scope, pin) => {
      if (!PIN_SCOPES.includes(scope) || !pin?.field) return
      const current = get().pinnedFilters?.[scope] || []
      const exists = current.some((item) => samePin(item, pin))
      const next = exists
        ? current.filter((item) => !samePin(item, pin))
        : [...current, { field: pin.field, value: pin.value, label: pin.label || '' }]
      const pinnedFilters = { ...get().pinnedFilters, [scope]: next }
      persist(pinnedFilters)
      set({ pinnedFilters })
      refreshList(scope)
    },

    clearPinnedFilters: (scope) => {
      if (!PIN_SCOPES.includes(scope)) return
      const pinnedFilters = { ...get().pinnedFilters, [scope]: [] }
      persist(pinnedFilters)
      set({ pinnedFilters })
      refreshList(scope)
    },
  }
}
