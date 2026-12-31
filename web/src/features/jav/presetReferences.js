import { apiFetch } from '@/api/client'
import { normalizePresetQuery } from '@/features/jav/filterPresets'
import { fetchJavEditOptions } from '@/features/jav/api'
import { fetchJavFavoriteGroups } from '@/features/favorites/api'
import { getIdolDisplayName } from '@/utils/javIdol'
import { getJavTagDisplayName } from '@/utils/javTag'
import { zh } from '@/utils/i18n'

let refsCache = null
let refsPromise = null

const toMap = (list) => {
  const map = new Map()
  for (const item of Array.isArray(list) ? list : []) {
    const id = Number(item?.id)
    if (Number.isFinite(id)) map.set(id, item)
  }
  return map
}

// 校验/展示预设条件时需要的引用数据：女优、标签、片商、系列、收藏夹。
// 只请求一次，失败时下次再试。
export async function loadPresetReferences() {
  if (refsCache) return refsCache
  if (refsPromise) return refsPromise
  refsPromise = (async () => {
    const [editOptions, tagsRes, groups] = await Promise.all([
      fetchJavEditOptions(),
      apiFetch('/jav/tag-options'),
      fetchJavFavoriteGroups('jav').catch(() => []),
    ])
    let tags = []
    if (tagsRes.ok) {
      const data = await tagsRes.json()
      tags = Array.isArray(data) ? data : []
    }
    const refs = {
      idols: toMap(editOptions?.idols),
      tags: toMap(tags),
      studios: toMap(editOptions?.studios),
      series: toMap(editOptions?.series),
      groups: toMap(groups),
    }
    refsCache = refs
    return refs
  })()
  try {
    return await refsPromise
  } catch (err) {
    refsPromise = null
    throw err
  }
}

export function resetPresetReferences() {
  refsCache = null
  refsPromise = null
}

const formatHalf = (value) => {
  const num = Number(value)
  if (!Number.isFinite(num)) return ''
  return Number.isInteger(num) ? String(num) : num.toFixed(1)
}

const MOVIE_TYPE_LABELS = {
  censored: () => zh('有码', 'Censored'),
  uncensored: () => zh('无码', 'Uncensored'),
  unknown: () => zh('未知', 'Unknown'),
}

// 把 dev 的 preset query 拆成「可读标签 + 失效项 + 去掉失效项后的 query」
export function resolvePresetQuery(rawQuery, refs, config = null) {
  const query = normalizePresetQuery(rawQuery)
  const missing = []
  const labels = []
  const sanitized = JSON.parse(JSON.stringify(query))
  const showSimplified = Boolean(config?.jav_tag_show_simplified)
  const preferChinese = Boolean(config?.jav_idol_prefer_chinese_name)

  if (query.favoriteGroupId) {
    const group = refs?.groups?.get(Number(query.favoriteGroupId))
    if (group) {
      labels.push(zh(`收藏夹: ${group.name}`, `Favorite group: ${group.name}`))
    } else {
      missing.push(zh(`收藏夹 #${query.favoriteGroupId}`, `Favorite group #${query.favoriteGroupId}`))
      sanitized.favoriteGroupId = null
    }
  }
  if (query.search) labels.push(zh(`搜索: ${query.search}`, `Search: ${query.search}`))
  for (const rawId of query.idolIds) {
    const id = Number(rawId)
    const idol = refs?.idols?.get(id)
    if (idol) {
      labels.push(zh(`女优: ${getIdolDisplayName(idol, preferChinese)}`, `Idol: ${getIdolDisplayName(idol, preferChinese)}`))
    } else {
      missing.push(zh(`女优 #${id}`, `Idol #${id}`))
      sanitized.idolIds = sanitized.idolIds.filter((value) => Number(value) !== id)
    }
  }
  for (const rawId of query.tagIds) {
    const id = Number(rawId)
    const tag = refs?.tags?.get(id)
    if (tag) {
      labels.push(zh(`标签: ${getJavTagDisplayName(tag, showSimplified)}`, `Tag: ${getJavTagDisplayName(tag, showSimplified)}`))
    } else {
      missing.push(zh(`标签 #${id}`, `Tag #${id}`))
      sanitized.tagIds = sanitized.tagIds.filter((value) => Number(value) !== id)
    }
  }
  if (query.studio) {
    const id = Number(query.studio.id)
    const studio = refs?.studios?.get(id)
    if (id === 0 || studio) {
      const name = id === 0 ? zh('未知片商', 'Unknown studio') : studio.name || query.studio.name || `#${id}`
      labels.push(zh(`片商: ${name}`, `Studio: ${name}`))
    } else {
      missing.push(zh(`片商 #${id}`, `Studio #${id}`))
      sanitized.studio = null
    }
  }
  if (query.series) {
    const id = Number(query.series.id)
    const series = refs?.series?.get(id)
    if (id === 0 || series) {
      const name = id === 0 ? zh('无系列', 'No series') : series?.name || query.series.name || `#${id}`
      labels.push(zh(`系列: ${name}`, `Series: ${name}`))
    } else {
      missing.push(zh(`系列 #${id}`, `Series #${id}`))
      sanitized.series = null
    }
  }
  if (query.prefix) labels.push(zh(`番号: ${query.prefix}`, `Code: ${query.prefix}`))
  if (query.movieType) {
    const label = MOVIE_TYPE_LABELS[query.movieType]?.() || query.movieType
    labels.push(zh(`影片类型: ${label}`, `Movie type: ${label}`))
  }
  if (query.actorCounts.length) {
    labels.push(
      zh(
        `女优数量: ${query.actorCounts.map((count) => (count === 0 ? '无女优' : `${count} 人`)).join('、')}`,
        `Actress count: ${query.actorCounts.map((count) => (count === 0 ? 'No actresses' : count)).join(', ')}`
      )
    )
  } else if (query.soloOnly) {
    labels.push(zh('单体作品', 'Solo works'))
  }
  if (query.watched === 'watched') labels.push(zh('已观看', 'Watched'))
  else if (query.watched === 'unwatched') labels.push(zh('未观看', 'Unwatched'))
  if (query.favoriteRatingEnabled) {
    const range = `${formatHalf(query.favoriteRatingMin)}–${formatHalf(query.favoriteRatingMax)}`
    labels.push(zh(`喜爱度: ${range}`, `Favorite rating: ${range}`))
  }
  if (query.favoriteOnly) labels.push(zh('只看收藏', 'Favorites only'))
  else if (query.favoriteExclude) labels.push(zh('排除收藏', 'Exclude favorites'))
  if (query.favoriteActress) labels.push(zh('收藏女优作品', 'Favorite idols'))
  else if (query.favoriteActressExclude) labels.push(zh('排除收藏女优', 'Exclude favorite idols'))
  if (query.workAgeEnabled) {
    const range = `${query.workAgeMin}–${query.workAgeMax} 岁`
    labels.push(zh(`拍摄年龄: ${range}`, `Shoot age: ${range}`))
  }
  if (query.orgasmMin > 0) labels.push(zh(`高潮次数 ≥ ${query.orgasmMin}`, `Orgasm count ≥ ${query.orgasmMin}`))

  return { labels, missing, query: sanitized }
}
