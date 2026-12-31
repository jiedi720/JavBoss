import { normalizePresetQuery } from '@/features/jav/filterPresets'
import { getIdolDisplayName } from '@/utils/javIdol'
import { getJavTagDisplayName } from '@/utils/javTag'
import { zh } from '@/utils/i18n'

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

// dev 的筛选器 query（前端 state/URL 使用的结构）→ 常用筛选表里的 filters。
export function queryToPresetFilters(rawQuery) {
  const query = normalizePresetQuery(rawQuery)
  return {
    search: query.search,
    idol_ids: query.idolIds,
    tag_ids: query.tagIds,
    studio_id: query.studio ? Number(query.studio.id) : null,
    series_id: query.series ? Number(query.series.id) : null,
    prefix: query.prefix,
    actor_counts: query.actorCounts,
    movie_type: query.movieType,
    favorite_group_id: query.favoriteGroupId || null,
    favorite_ratings: [],
    solo_only: query.soloOnly,
    watched: query.watched,
    favorite_rating_enabled: query.favoriteRatingEnabled,
    favorite_rating_min: query.favoriteRatingMin,
    favorite_rating_max: query.favoriteRatingMax,
    favorite_only: query.favoriteOnly,
    favorite_exclude: query.favoriteExclude,
    favorite_actress: query.favoriteActress,
    favorite_actress_exclude: query.favoriteActressExclude,
    work_age_enabled: query.workAgeEnabled,
    work_age_min: query.workAgeMin,
    work_age_max: query.workAgeMax,
    orgasm_min: query.orgasmMin,
  }
}

const refOf = (list, kind, id) => {
  const map = list?.[kind]
  if (!map) return null
  return map[id] ?? map[String(id)] ?? null
}

// 常用筛选 filters + 后端解析出来的引用名 → 可读标签、失效项、去掉失效项后的 dev query。
export function resolvePreset(preset, list, config = null) {
  const filters = preset?.filters || {}
  const missing = []
  const labels = []
  const showSimplified = Boolean(config?.jav_tag_show_simplified)
  const preferChinese = Boolean(config?.jav_idol_prefer_chinese_name)

  const favoriteGroupId = filters.favorite_group_id || null
  if (favoriteGroupId) {
    const group = refOf(list, 'groups', favoriteGroupId)
    if (group) labels.push(zh(`收藏夹: ${group.name}`, `Favorite group: ${group.name}`))
    else missing.push(zh(`收藏夹 #${favoriteGroupId}`, `Favorite group #${favoriteGroupId}`))
  }
  if (filters.search) labels.push(zh(`搜索: ${filters.search}`, `Search: ${filters.search}`))

  const idolIds = []
  for (const rawId of filters.idol_ids || []) {
    const id = Number(rawId)
    const idol = refOf(list, 'idols', id)
    if (idol) {
      idolIds.push(id)
      const name = getIdolDisplayName(idol, preferChinese)
      labels.push(zh(`女优: ${name}`, `Idol: ${name}`))
    } else {
      missing.push(zh(`女优 #${id}`, `Idol #${id}`))
    }
  }
  const tagIds = []
  for (const rawId of filters.tag_ids || []) {
    const id = Number(rawId)
    const tag = refOf(list, 'tags', id)
    if (tag) {
      tagIds.push(id)
      const name = getJavTagDisplayName(tag, showSimplified)
      labels.push(zh(`标签: ${name}`, `Tag: ${name}`))
    } else {
      missing.push(zh(`标签 #${id}`, `Tag #${id}`))
    }
  }

  let studio = null
  if (filters.studio_id !== null && filters.studio_id !== undefined) {
    const id = Number(filters.studio_id)
    const ref = id === 0 ? { id: 0, name: zh('未知片商', 'Unknown studio') } : refOf(list, 'studios', id)
    if (ref) {
      studio = { id, name: ref.name || `#${id}` }
      labels.push(zh(`片商: ${studio.name}`, `Studio: ${studio.name}`))
    } else {
      missing.push(zh(`片商 #${id}`, `Studio #${id}`))
    }
  }

  let series = null
  if (filters.series_id !== null && filters.series_id !== undefined) {
    const id = Number(filters.series_id)
    let name = ''
    if (id === 0) name = zh('无系列', 'No series')
    else if (id === -1) name = zh('未知系列', 'Unknown series')
    else {
      const ref = refOf(list, 'series', id)
      if (ref) name = ref.zh_name || ref.name || `#${id}`
    }
    if (name) {
      series = { id, name }
      labels.push(zh(`系列: ${name}`, `Series: ${name}`))
    } else {
      missing.push(zh(`系列 #${id}`, `Series #${id}`))
    }
  }

  if (filters.prefix) labels.push(zh(`番号: ${filters.prefix}`, `Code: ${filters.prefix}`))
  if (filters.movie_type) {
    const label = MOVIE_TYPE_LABELS[filters.movie_type]?.() || filters.movie_type
    labels.push(zh(`影片类型: ${label}`, `Movie type: ${label}`))
  }
  const actorCounts = (filters.actor_counts || []).map(Number).filter(Number.isFinite)
  if (actorCounts.length) {
    labels.push(
      zh(
        `女优数量: ${actorCounts.map((count) => (count === 0 ? '无女优' : `${count} 人`)).join('、')}`,
        `Actress count: ${actorCounts.map((count) => (count === 0 ? 'No actresses' : count)).join(', ')}`
      )
    )
  } else if (filters.solo_only) {
    labels.push(zh('单体作品', 'Solo works'))
  }

  if (filters.watched === 'watched') labels.push(zh('已观看', 'Watched'))
  else if (filters.watched === 'unwatched') labels.push(zh('未观看', 'Unwatched'))

  let favoriteRatingEnabled = Boolean(filters.favorite_rating_enabled)
  let favoriteRatingMin = Number(filters.favorite_rating_min) || 0
  let favoriteRatingMax = Number(filters.favorite_rating_max) || 5
  if (!favoriteRatingEnabled && Array.isArray(filters.favorite_ratings) && filters.favorite_ratings.length) {
    favoriteRatingEnabled = true
    favoriteRatingMin = Math.min(...filters.favorite_ratings.map(Number))
    favoriteRatingMax = Math.max(...filters.favorite_ratings.map(Number))
  }
  if (favoriteRatingEnabled) {
    const range = `${formatHalf(favoriteRatingMin)}–${formatHalf(favoriteRatingMax)}`
    labels.push(zh(`喜爱度: ${range}`, `Favorite rating: ${range}`))
  }
  if (filters.favorite_only) labels.push(zh('只看收藏', 'Favorites only'))
  else if (filters.favorite_exclude) labels.push(zh('排除收藏', 'Exclude favorites'))
  if (filters.favorite_actress) labels.push(zh('收藏女优作品', 'Favorite idols'))
  else if (filters.favorite_actress_exclude) labels.push(zh('排除收藏女优', 'Exclude favorite idols'))
  if (filters.work_age_enabled) {
    const min = Number(filters.work_age_min) || 18
    const max = Number(filters.work_age_max) || 60
    const range = `${min}–${max} 岁`
    labels.push(zh(`拍摄年龄: ${range}`, `Shoot age: ${range}`))
  }
  if (Number(filters.orgasm_min) > 0) {
    labels.push(zh(`高潮次数 ≥ ${Number(filters.orgasm_min)}`, `Orgasm count ≥ ${Number(filters.orgasm_min)}`))
  }

  const query = normalizePresetQuery({
    search: filters.search || '',
    prefix: filters.prefix || '',
    idolIds,
    tagIds,
    studio,
    series,
    soloOnly: Boolean(filters.solo_only),
    watched: filters.watched || '',
    favoriteRatingEnabled,
    favoriteRatingMin,
    favoriteRatingMax,
    favoriteOnly: Boolean(filters.favorite_only),
    favoriteExclude: Boolean(filters.favorite_exclude),
    favoriteActress: Boolean(filters.favorite_actress),
    favoriteActressExclude: Boolean(filters.favorite_actress_exclude),
    favoriteGroupId,
    actorCounts,
    movieType: filters.movie_type || '',
    workAgeEnabled: Boolean(filters.work_age_enabled),
    workAgeMin: Number(filters.work_age_min) || 18,
    workAgeMax: Number(filters.work_age_max) || 60,
    orgasmMin: Math.max(0, Number(filters.orgasm_min) || 0),
  })

  return { labels, missing, query }
}
