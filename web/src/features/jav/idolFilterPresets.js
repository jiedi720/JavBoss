// Saved idol profile filter presets (age / height / cup / bust / waist / hips)
// plus the favorites filters (favorite group, favorites only, exclude favorites).
// Like the JAV presets these live in localStorage only.
import { normalizeIdolProfileFilters } from '@/constants/jav'

const STORAGE_KEY = 'javboss.idolFilterPresets.v1'
const MAX_PRESETS = 40
const MAX_NAME_LENGTH = 40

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
    /* fall through */
  }
  return `idol-preset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

const toPositiveGroupId = (value) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

// Old presets only stored `filters`; missing favorites fields default to off.
export function normalizeIdolFilterPreset(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const filterSource =
    source.filters && typeof source.filters === 'object'
      ? source.filters
      : source.height || source.age || source.cup || source.bust || source.waist || source.hips
        ? source
        : {}
  const favorite = Boolean(source.favorite)
  const favoriteExclude = !favorite && Boolean(source.favoriteExclude)
  return {
    filters: normalizeIdolProfileFilters(filterSource),
    favoriteGroupId: toPositiveGroupId(source.favoriteGroupId),
    favorite,
    favoriteExclude,
  }
}

export function readIdolFilterPresets() {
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
        ...normalizeIdolFilterPreset(preset),
        createdAt: Number(preset.createdAt) || 0,
      }))
      .filter((preset) => preset.name)
      .slice(0, MAX_PRESETS)
  } catch {
    return []
  }
}

export function writeIdolFilterPresets(list) {
  const next = Array.isArray(list) ? list.slice(0, MAX_PRESETS) : []
  const storage = getStorage()
  if (storage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      /* quota or private mode: keep the in-memory list */
    }
  }
  return next
}

export function upsertIdolFilterPreset(list, name, state) {
  const cleanName = String(name || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME_LENGTH)
  const presets = Array.isArray(list) ? list : []
  if (!cleanName) return presets
  const normalized = normalizeIdolFilterPreset(state)
  const now = Date.now()
  const existing = presets.find((preset) => preset.name === cleanName)
  if (existing) {
    return presets.map((preset) =>
      preset.id === existing.id ? { ...preset, ...normalized, createdAt: now } : preset
    )
  }
  return [{ id: makeId(), name: cleanName, ...normalized, createdAt: now }, ...presets].slice(
    0,
    MAX_PRESETS
  )
}

export function removeIdolFilterPreset(list, id) {
  return (Array.isArray(list) ? list : []).filter((preset) => preset.id !== id)
}

export function countIdolFilterConditions(presetOrFilters) {
  const normalized = normalizeIdolFilterPreset(presetOrFilters)
  let count = Object.values(normalized.filters).filter((value) => value && value.enabled).length
  if (normalized.favoriteGroupId) count += 1
  if (normalized.favorite) count += 1
  if (normalized.favoriteExclude) count += 1
  return count
}
