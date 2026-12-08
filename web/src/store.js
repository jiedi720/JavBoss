import { createListResources } from '@/query/createListResources'
import { createVideoSlice } from '@/state/createVideoSlice'
import { createJavSlice } from '@/state/createJavSlice'
import { createNavigationSlice } from '@/state/createNavigationSlice'
import { createFavoriteSlice } from '@/state/createFavoriteSlice'
import { createCatalogSlice } from '@/state/createCatalogSlice'
import { createConfigSlice } from '@/state/createConfigSlice'
import { createTagSlice } from '@/state/createTagSlice'
import { createDirectorySlice } from '@/state/createDirectorySlice'
import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { withNavigation } from '@/navigation/createNavigationState'
import { normalizePinnedFilters } from '@/state/pinnedFilters'
import { createWatchedTimeSlice } from '@/state/createWatchedTimeSlice'
import { createPinnedFilterBridge } from '@/state/pinnedBridge'

export { videoSelectionKey } from '@/state/model'

function createBaseAppState(set, get) {
  const lists = createListResources({ set, get })
  const invalidateDirectoryScopedRequests = () => {
    Object.values(lists).forEach((list) => list.invalidate())
    get().invalidateTagRequests()
    get().invalidateFavoriteRequests()
  }
  return {
    ...createWatchedTimeSlice({ set }),
    ...createVideoSlice({ set, get, lists }),
    ...createJavSlice({ set, get, lists }),
    ...createNavigationSlice({ set, get }),
    ...createFavoriteSlice({ set, get }),
    ...createCatalogSlice({ set, get, lists }),
    ...createConfigSlice({ get, set }),
    ...createTagSlice({ get, set }),
    ...createPinnedFilterBridge({ set, get }),
    ...createDirectorySlice({ set, get, invalidateDirectoryScopedRequests }),
  }
}
export const createAppState = withNavigation(createBaseAppState)

import { projectQuery } from '@/navigation/queryState'

// 投影包装：组件读到的永远是「扁平字段 + navigation 的当前值」。
// 上游在 store 初始化里替换 api.getState/api.subscribe，但在 persist 外层下不一定生效；
// 这里直接包在导出的 useStore 上，保证订阅、取值、setState 都拿到同一份投影。
const baseStore = create(persist(createAppState, {
  name: 'javboss-filter-pins',
  storage: createJSONStorage(() => sessionStorage),
  merge: (saved, current) => ({
    ...current,
    navigation: { ...current.navigation, pins: normalizePinnedFilters(saved?.pinnedFilters) },
    tagFilterMutations: saved?.tagFilterMutations || [],
    deletedFavoriteGroups: saved?.deletedFavoriteGroups || {},
  }),
  partialize: (state) => ({
    pinnedFilters: state.navigation?.pins,
    tagFilterMutations: state.tagFilterMutations,
    deletedFavoriteGroups: state.deletedFavoriteGroups,
  }),
}))

const projections = new WeakMap()
const projectState = (state) => {
  if (!state) return state
  let projected = projections.get(state)
  if (!projected) {
    projected = { ...state, ...projectQuery(state.navigation) }
    projections.set(state, projected)
  }
  return projected
}
const boundSubscribe = baseStore.subscribe
const boundGetState = baseStore.getState

export const useStore = Object.assign(
  (selector) => baseStore((state) => selector(projectState(state))),
  {
    getState: () => projectState(boundGetState()),
    getInitialState: () => projectState(baseStore.getInitialState()),
    setState: (partial) => baseStore.getState().updateQuery(partial),
    subscribe: (listener) =>
      boundSubscribe((state, previous) => listener(projectState(state), projectState(previous))),
  }
)

if (typeof window !== 'undefined') window.__jbStore = useStore
