import { useStore } from '@/store'
import { useEffect, useMemo, useState } from 'react'
import { compareJavTags, groupTagsByCategory, withDefaultTagCategory } from '@/features/tags/tagCategories'
import { isUserJavTag } from '@/constants/jav'
import { fetchJavTagCategories } from '@/features/jav/api'

let categoriesCache = null
let categoriesPromise = null

function ensureTagCategories() {
  if (categoriesCache) return Promise.resolve(categoriesCache)
  if (!categoriesPromise) {
    categoriesPromise = fetchJavTagCategories()
      .then((cats) => {
        categoriesCache = withDefaultTagCategory(Array.isArray(cats) ? cats : [])
        return categoriesCache
      })
      .catch(() => withDefaultTagCategory([]))
      .finally(() => {
        categoriesPromise = null
      })
  }
  return categoriesPromise
}

export function buildJavTagOrderIndex(tagOptions, categories) {
  if (orderCache && orderCache.tagOptions === tagOptions && orderCache.categories === categories) {
    return orderCache.rank
  }
  const cats = withDefaultTagCategory(Array.isArray(categories) ? categories : [])
  const inManagementOrder = groupTagsByCategory(tagOptions || [], cats).flatMap((group) =>
    group.tags.slice().sort(compareJavTags)
  )
  const ordered = [
    ...inManagementOrder.filter((tag) => isUserJavTag(tag)),
    ...inManagementOrder.filter((tag) => !isUserJavTag(tag)),
  ]
  const rank = new Map()
  ordered.forEach((tag, index) => {
    const id = Number(tag?.id)
    if (Number.isFinite(id)) rank.set(id, index)
  })
  orderCache = { tagOptions, categories, rank }
  return rank
}

let orderCache = null

let tagOptionsRequested = false

// Returns the tag ids in "custom first, then tag-management order" sequence.
// Used by JAV cover cards (including hover cards) so their tag rows match the
// tag manager instead of the alphabetical SQL fallback.
export function useJavCardTagOrder() {
  const tagOptions = useStore((state) => state.javTagOptions || [])
  const storedCategories = useStore((state) => state.javTagCategories || null)
  const [fetchedCategories, setFetchedCategories] = useState(categoriesCache)

  useEffect(() => {
    if (!tagOptionsRequested && !tagOptions.length) {
      tagOptionsRequested = true
      void useStore.getState().loadJavTags?.({ skipUnchanged: true })
    }
    if (storedCategories || categoriesCache) return undefined
    let active = true
    void ensureTagCategories().then((cats) => {
      if (active) setFetchedCategories(cats)
    })
    return () => {
      active = false
    }
  }, [storedCategories, tagOptions.length])

  return useMemo(() => {
    if (!tagOptions.length) return null
    return buildJavTagOrderIndex(tagOptions, storedCategories || fetchedCategories || [])
  }, [fetchedCategories, storedCategories, tagOptions])
}
