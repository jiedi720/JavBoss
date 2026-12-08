// 把固定的筛选条件合并进列表请求参数。
// 只影响"发出去的请求"，不动用户的筛选状态：所以在列表里清空或继续筛选时，
// 固定的条件依然生效；取消固定才消失。

function toId(value) {
  const parsed = Number.parseInt(String(value), 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

function uniqueIds(list) {
  return Array.from(new Set(list.filter((id) => Number.isFinite(id) && id > 0)))
}

export function mergePinnedFilters(query, pins) {
  if (!Array.isArray(pins) || pins.length === 0) return query
  const next = { ...query }
  for (const pin of pins) {
    if (!pin || !pin.field) continue
    switch (pin.field) {
      case 'tagIds': {
        const id = toId(pin.value)
        if (!id) break
        if (Array.isArray(next.tagIds)) next.tagIds = uniqueIds([...next.tagIds, id])
        else if (Array.isArray(next.tags)) next.tags = uniqueIds([...next.tags, id])
        else next.tagIds = [id]
        break
      }
      case 'idolIds': {
        const id = toId(pin.value)
        if (id) next.idolIds = uniqueIds([...(next.idolIds || []), id])
        break
      }
      case 'studio': {
        const id = toId(pin.value)
        if (!id) break
        if ('studioId' in next) {
          if (next.studioId === null || next.studioId === undefined) next.studioId = id
        } else if (!next.studio) {
          next.studio = { id, name: pin.label || '' }
        }
        break
      }
      case 'series': {
        const id = toId(pin.value)
        if (!id) break
        if ('seriesId' in next) {
          if (!next.seriesId) next.seriesId = id
        } else if (!next.series) {
          next.series = { id, name: pin.label || '' }
        }
        break
      }
      case 'favoriteGroupId': {
        const id = toId(pin.value)
        if (id && !next.favoriteGroupId) next.favoriteGroupId = id
        break
      }
      default:
        break
    }
  }
  return next
}

// 便捷包装：state 里取对应 scope 的 pins。
export function withPinned(queryFn, scope) {
  return (state) => mergePinnedFilters(queryFn(state), state?.pinnedFilters?.[scope])
}
