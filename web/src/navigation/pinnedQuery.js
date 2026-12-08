// 把固定筛选条件合并进列表请求参数。pins 形状：{ scope: { key: { field: value } } }
// 只影响请求，不改用户筛选状态。

const TARGET_FIELDS = {
  tagIds: 'tagIds',
  idolIds: 'idolIds',
  videoTagIds: 'tags',
  javTags: 'tagIds',
  javIdolIds: 'idolIds',
  studio: 'studioId',
  javStudioId: 'studioId',
  series: 'seriesId',
  javSeriesId: 'seriesId',
  favoriteGroupId: 'favoriteGroupId',
  javPrefix: 'prefix',
  javMovieType: 'movieType',
  javActorCounts: 'actorCounts',
  javSoloOnly: 'soloOnly',
  searchTerm: 'search',
  javSearchTerm: 'search',
}
const ADDITIVE = new Set(['tags', 'tagIds', 'idolIds'])

export function mergePinnedFilters(query, pins) {
  if (!pins || typeof pins !== 'object') return query
  const entries = Object.values(pins)
  if (!entries.length) return query
  const next = { ...query }
  for (const values of entries) {
    if (!values || typeof values !== 'object') continue
    for (const [field, value] of Object.entries(values)) {
      const target = TARGET_FIELDS[field]
      if (!target) continue
      if (ADDITIVE.has(target)) {
        const list = (Array.isArray(value) ? value : [value]).filter(Boolean)
        const current = Array.isArray(next[target]) ? next[target] : []
        const missing = list.filter((id) => !current.includes(id))
        if (missing.length) next[target] = [...current, ...missing]
        continue
      }
      if (next[target] === undefined || next[target] === null || next[target] === '') next[target] = value
    }
  }
  return next
}

export function withPinned(queryFn, scope) {
  return (state) => mergePinnedFilters(queryFn(state), state?.pinnedFilters?.[scope])
}
