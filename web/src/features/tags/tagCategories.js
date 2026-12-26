export function withDefaultTagCategory(categories) {
  const storedCategories = [...categories]
  const occupiedSortOrders = new Set(
    storedCategories
      .map((category) => Number(category?.sort_order))
      .filter((sortOrder) => Number.isInteger(sortOrder) && sortOrder >= 0)
  )
  let defaultSortOrder = 0
  while (occupiedSortOrders.has(defaultSortOrder)) defaultSortOrder += 1
  return [
    ...storedCategories,
    {
      id: 0,
      name: '默认分类',
      is_default: true,
      sort_order: defaultSortOrder,
    },
  ].sort((a, b) => {
    const orderA = Number(a?.sort_order) || 0
    const orderB = Number(b?.sort_order) || 0
    if (orderA !== orderB) return orderA - orderB
    return Number(a?.id) - Number(b?.id)
  })
}

export function compareJavTags(a, b) {
  const orderA = Number(a?.sort_order) || 0
  const orderB = Number(b?.sort_order) || 0
  if (orderA && orderB && orderA !== orderB) return orderA - orderB
  if (orderA && !orderB) return -1
  if (!orderA && orderB) return 1

  const rawCountA = Number(a?.count)
  const rawCountB = Number(b?.count)
  const countA = Number.isFinite(rawCountA) ? rawCountA : 0
  const countB = Number.isFinite(rawCountB) ? rawCountB : 0
  if (countB !== countA) return countB - countA

  const nameOrder = String(a?.name || '').localeCompare(String(b?.name || ''))
  if (nameOrder !== 0) return nameOrder
  return Number(a?.id || 0) - Number(b?.id || 0)
}

export function groupTagsByCategory(tags, categories) {
  const groups = new Map()
  for (const tag of tags) {
    const category = String(tag?.category || '').trim()
    if (!groups.has(category)) groups.set(category, [])
    groups.get(category).push(tag)
  }
  const categoryOrder = new Map(
    categories.map((category, index) => [
      category?.is_default ? '' : String(category?.name || '').trim(),
      index,
    ])
  )
  return Array.from(groups.entries())
    .map(([category, groupTags]) => ({ category, tags: groupTags }))
    .sort((a, b) => {
      const orderA = categoryOrder.get(a.category) ?? categoryOrder.size
      const orderB = categoryOrder.get(b.category) ?? categoryOrder.size
      if (orderA !== orderB) return orderA - orderB
      return a.category.localeCompare(b.category)
    })
}

export const JAV_TAG_CATEGORY_ENGLISH_LABELS = {
  默认分类: 'Default',
  主题: 'Theme',
  角色: 'Role',
  服装: 'Clothing',
  体型: 'Body type',
  行为: 'Activity',
  玩法: 'Play',
  类别: 'Type',
  场景: 'Scene',
  其他: 'Other',
}
