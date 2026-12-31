import { apiFetch } from '@/api/client'

// Saved JAV filter presets. Filters are a purely client-side convenience, so the
// list lives in localStorage (same approach as the sort/theme preferences) and
// never touches the server config.
import { JAV_FAVORITE_RATINGS, normalizeJavActorCounts, normalizeJavMovieType } from '@/constants/jav'
const STORAGE_KEY = 'javboss.javFilterPresets.v1'
const MAX_PRESETS = 40
const MAX_NAME_LENGTH = 40

const toPositiveIds = (ids) =>
  Array.from(
    new Set(
      (Array.isArray(ids) ? ids : [])
        .map((id) => Number(id))
        .filter((id) => Number.isFinite(id) && id > 0)
    )
  )

const toHalfStar = (value, fallback) => {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(5, Math.max(0, Math.round(parsed * 2) / 2))
}

export function normalizePresetQuery(raw) {
  const query = raw || {}
  const studioId = Number(query?.studio?.id)
  const hasStudio = Number.isFinite(studioId) && studioId >= 0
  const seriesId = Number(query?.series?.id)
  const hasSeries = Number.isFinite(seriesId) && seriesId > 0
  const favoriteRatings = Array.isArray(query?.favoriteRatings)
    ? JAV_FAVORITE_RATINGS.filter((rating) => query.favoriteRatings.includes(rating))
    : (() => {
        if (!query?.favoriteRatingEnabled) return []
        const min = toHalfStar(query?.favoriteRatingMin, 0.5)
        const max = toHalfStar(query?.favoriteRatingMax, 5)
        if (min > max) return []
        return JAV_FAVORITE_RATINGS.filter((rating) => rating >= min && rating <= max)
      })()
  return {
    search: String(query?.search || '').trim(),
    prefix: String(query?.prefix || '')
      .trim()
      .toUpperCase(),
    idolIds: toPositiveIds(query?.idolIds),
    tagIds: toPositiveIds(query?.tagIds),
    studio: hasStudio
      ? { id: studioId, name: String(query?.studio?.name || '').trim() }
      : null,
    series: hasSeries
      ? { id: seriesId, name: String(query?.series?.name || '').trim() }
      : null,
    soloOnly: Boolean(query?.soloOnly),
    watched:
      query?.watched === 'watched' || query?.watched === 'unwatched' ? query.watched : '',
    favoriteRatings,
    // 作品收藏夹弹层里的筛选项：只看收藏 / 排除收藏 / 收藏女优作品 / 选中的收藏夹
    favoriteOnly: Boolean(query?.favoriteOnly),
    favoriteExclude: !query?.favoriteOnly && Boolean(query?.favoriteExclude),
    favoriteActress: Boolean(query?.favoriteActress),
    favoriteActressExclude:
      !query?.favoriteActress && Boolean(query?.favoriteActressExclude),
    favoriteGroupId: toPositiveIds([query?.favoriteGroupId])[0] || null,
    // 演员人数 / 有码无码 / 拍摄年龄，漏掉就会被 normalize 静默丢掉
    actorCounts: normalizeJavActorCounts(query?.actorCounts),
    movieType: normalizeJavMovieType(query?.movieType),
    workAgeEnabled: Boolean(query?.workAge?.enabled ?? query?.workAgeEnabled),
    workAgeMin: Math.min(60, Math.max(18, Number(query?.workAge?.min ?? query?.workAgeMin) || 18)),
    workAgeMax: Math.min(60, Math.max(18, Number(query?.workAge?.max ?? query?.workAgeMax) || 60)),
    // 高潮次数下限：normalize 少写一行就等于预设里存了但应用时被丢掉。
    orgasmMin: Math.max(0, Math.floor(Number(query?.orgasmMin) || 0)),
  }
}

export function countPresetConditions(raw) {
  const query = normalizePresetQuery(raw)
  let count = 0
  if (query.search) count += 1
  if (query.prefix) count += 1
  count += query.idolIds.length
  count += query.tagIds.length
  if (query.studio) count += 1
  if (query.series) count += 1
  if (query.soloOnly) count += 1
  if (query.watched) count += 1
  if (query.favoriteRatings.length > 0) count += 1
  if (query.favoriteOnly) count += 1
  if (query.favoriteExclude) count += 1
  if (query.favoriteActress) count += 1
  if (query.favoriteActressExclude) count += 1
  if (query.favoriteGroupId) count += 1
  count += query.actorCounts.length
  if (query.movieType) count += 1
  if (query.workAgeEnabled) count += 1
  if (query.orgasmMin > 0) count += 1
  return count
}

const getStorage = () => {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

const makeId = () => {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
  } catch {
    /* fall through to the timestamp id */
  }
  return `preset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function readFilterPresets() {
  const storage = getStorage()
  if (!storage) return []
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY) || '[]')
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((preset) => preset && typeof preset === 'object')
      .map((preset) => ({
        id: String(preset.id || makeId()),
        name: String(preset.name || '').trim().slice(0, MAX_NAME_LENGTH),
        query: normalizePresetQuery(preset.query),
        createdAt: Number(preset.createdAt) || 0,
        updatedAt: Number(preset.updatedAt) || Number(preset.createdAt) || 0,
      }))
      .filter((preset) => preset.name)
      .slice(0, MAX_PRESETS)
  } catch {
    return []
  }
}

export async function fetchServerPresets() {
  try {
    const res = await apiFetch('/jav-filter-presets')
    if (!res.ok) return null
    const data = await res.json()
    const list = Array.isArray(data.presets) ? data.presets : []
    const normalized = list
      .filter((preset) => preset && typeof preset === 'object')
      .map((preset) => ({
        id: String(preset.id || makeId()),
        name: String(preset.name || '').trim().slice(0, MAX_NAME_LENGTH),
        query: normalizePresetQuery(preset.query),
        createdAt: Number(preset.createdAt) || 0,
        updatedAt: Number(preset.updatedAt) || 0,
      }))
      .filter((preset) => preset.name)
      .slice(0, MAX_PRESETS)
    writeFilterPresets(normalized)
    return normalized
  } catch {
    return null
  }
}

export async function pushServerPresets(list) {
  try {
    const presets = (list || []).slice(0, MAX_PRESETS).map(({ id, name, query }) => ({ id, name, query }))
    const res = await apiFetch('/jav-filter-presets', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ presets }),
    })
    return res.ok
  } catch {
    return false
  }
}

export function writeFilterPresets(list) {
  const next = Array.isArray(list) ? list.slice(0, MAX_PRESETS) : []
  const storage = getStorage()
  if (storage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      /* quota or private mode: keep working with the in-memory list */
    }
  }
  return next
}

// Saving with an existing name overwrites that preset instead of creating a
// duplicate, which is what the "update this preset" flow expects.
export function upsertFilterPreset(list, name, query) {
  const cleanName = String(name || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME_LENGTH)
  if (!cleanName) return Array.isArray(list) ? list : []
  const presets = Array.isArray(list) ? list : []
  const normalizedQuery = normalizePresetQuery(query)
  const now = Date.now()
  const existing = presets.find((preset) => preset.name === cleanName)
  if (existing) {
    return writeFilterPresets(
      presets.map((preset) =>
        preset.name === cleanName
          ? { ...preset, query: normalizedQuery, updatedAt: now }
          : preset
      )
    )
  }
  return writeFilterPresets([
    { id: makeId(), name: cleanName, query: normalizedQuery, createdAt: now, updatedAt: now },
    ...presets,
  ])
}

export function updateFilterPreset(list, id, patch = {}) {
  const presets = Array.isArray(list) ? list : []
  const now = Date.now()
  return writeFilterPresets(
    presets.map((preset) => {
      if (String(preset.id) !== String(id)) return preset
      const nextName =
        patch.name === undefined
          ? preset.name
          : String(patch.name).replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH) || preset.name
      const nextQuery = patch.query === undefined ? preset.query : normalizePresetQuery(patch.query)
      return { ...preset, name: nextName, query: nextQuery, updatedAt: now }
    })
  )
}

export function removeFilterPreset(list, id) {
  const presets = Array.isArray(list) ? list : []
  return writeFilterPresets(presets.filter((preset) => String(preset.id) !== String(id)))
}

export { STORAGE_KEY as FILTER_PRESETS_STORAGE_KEY, MAX_PRESETS, MAX_NAME_LENGTH }
