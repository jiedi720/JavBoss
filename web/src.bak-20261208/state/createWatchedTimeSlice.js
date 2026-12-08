import { mergeWatchedTimeTotals } from '@/features/playback/watchedTimeState'

export function createWatchedTimeSlice({ set }) {
  return {
    watchedTimes: { videos: {}, javs: {} },
    // A reset must be able to lower a total, which the merge-only updater
    // refuses to do.
    clearWatchedTime: (entityType, entityId) =>
      set((state) => {
        const key = entityType === 'javs' ? 'javs' : 'videos'
        const bucket = state.watchedTimes[key] || {}
        if (!bucket[entityId]) return state
        return {
          watchedTimes: {
            ...state.watchedTimes,
            [key]: { ...bucket, [entityId]: 0 },
          },
        }
      }),
    updateWatchedTimes: (snapshot) =>
      set((state) => {
        const watchedTimes = mergeWatchedTimeTotals(state.watchedTimes, snapshot)
        if (watchedTimes === state.watchedTimes) return state
        // Live totals are independent of list snapshots; subscribers read them
        // without rewriting list objects or intercepting unrelated state updates.
        return { watchedTimes }
      }),
  }
}
