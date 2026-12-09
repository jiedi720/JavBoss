import { isUserJavTag } from '@/constants/jav'

export function getJavTagDisplayName(tag, showSimplified = false) {
  const name = String(tag?.original_name || tag?.name || '').trim()
  if (!showSimplified || isUserJavTag(tag)) return name
  return String(tag?.simplified_name || name).trim() || name
}

// One place that decides which spellings a tag search box should match: the
// stored name, its simplified form, and every spelling merged into it. The
// server carries those aliases on each tag row, so global search, the tag
// manager and the filter editor all resolve "内衣" to "ランジェリーナ".
export function javTagSearchText(tag) {
  return [
    tag?.name,
    tag?.original_name,
    tag?.simplified_name,
    ...(Array.isArray(tag?.aliases) ? tag.aliases : []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

export function javTagMatchesQuery(tag, query) {
  const needle = String(query || '').trim().toLowerCase()
  if (!needle) return true
  return javTagSearchText(tag).includes(needle)
}

export function javTagMatchedAlias(tag, query) {
  const needle = String(query || '').trim().toLowerCase()
  if (!needle) return ''
  const name = String(tag?.name || '').toLowerCase()
  const simplified = String(tag?.simplified_name || '').toLowerCase()
  if (name.includes(needle) || simplified.includes(needle)) return ''
  const hit = (Array.isArray(tag?.aliases) ? tag.aliases : []).find((alias) =>
    String(alias || '').toLowerCase().includes(needle)
  )
  return hit || ''
}

export function withJavTagDisplayName(tag, showSimplified = false) {
  if (!tag || typeof tag !== 'object') return tag
  const originalName = String(tag?.original_name || tag?.name || '').trim()
  const displayName = getJavTagDisplayName(tag, showSimplified)
  if (displayName === tag.name && (!tag.original_name || tag.original_name === originalName)) {
    return tag
  }
  return {
    ...tag,
    name: displayName,
    original_name: originalName,
  }
}
