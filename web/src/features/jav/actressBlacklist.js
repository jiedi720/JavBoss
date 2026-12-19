import { useEffect, useSyncExternalStore } from 'react'
import { apiFetch } from '@/api/client'

// 女优黑名单：真身在 /opt/data/scripts/actress_filter.py 的 BLOCKED_ACTRESSES，
// 由 javboss_actress_blacklist_sync.py 导出成 JSON，后端 /jav/actress-blacklist 提供。
// 归一化规则必须和那份脚本一致：NFKC + 小写 + 去空白/中点/连字符/标点。
const BLACKLIST_STRIP = /[\s.\-_・·,，/、()（）[\]「」]+/g

export const normalizeActressName = (value) =>
  String(value || '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(BLACKLIST_STRIP, '')

let blacklistPromise = null
let blacklistSnapshot = null
const blacklistListeners = new Set()
const EMPTY_BLACKLIST = new Set()

const publishBlacklist = (keys) => {
  if (blacklistSnapshot === keys) return
  blacklistSnapshot = keys
  for (const listener of blacklistListeners) listener()
}

export const loadActressBlacklist = () => {
  if (!blacklistPromise) {
    blacklistPromise = apiFetch('/jav/actress-blacklist')
      .then(async (res) => {
        if (!res.ok) return EMPTY_BLACKLIST
        const data = await res.json()
        const keys = new Set((Array.isArray(data?.keys) ? data.keys : []).map((key) => String(key)))
        publishBlacklist(keys)
        return keys
      })
      .catch(() => {
        publishBlacklist(EMPTY_BLACKLIST)
        return EMPTY_BLACKLIST
      })
  }
  return blacklistPromise
}

const subscribeBlacklist = (listener) => {
  blacklistListeners.add(listener)
  return () => blacklistListeners.delete(listener)
}

// 所有女优卡片共用同一份黑名单快照，避免各卡片各自请求、状态不同步。
export const useActressBlacklist = () => {
  useEffect(() => {
    void loadActressBlacklist()
  }, [])
  const keys = useSyncExternalStore(
    subscribeBlacklist,
    () => blacklistSnapshot,
    () => null
  )
  return keys || EMPTY_BLACKLIST
}

export const isBlacklistedActress = (keys, name) =>
  Boolean(keys && keys.size && keys.has(normalizeActressName(name)))

// 番号划线口径（用户 2026-12-05 定）：作品里有黑名单女优**并且**这部作品被打了一星，
// 才给番号划红线；没打一星的作品番号不划线（番号是番号、女优是女优）。
export const isBlacklistedWork = (keys, entry) => {
  if (!keys || !keys.size) return false
  if (Number(entry?.favorite_rating) !== 1) return false
  const names = []
  if (Array.isArray(entry?.actor_refs)) names.push(...entry.actor_refs.map((actor) => actor?.name))
  if (Array.isArray(entry?.actors)) names.push(...entry.actors)
  if (Array.isArray(entry?.idols)) names.push(...entry.idols.map((idol) => idol?.name))
  if (Array.isArray(entry?.actresses)) names.push(...entry.actresses)
  return names.some((name) => isBlacklistedActress(keys, name))
}
