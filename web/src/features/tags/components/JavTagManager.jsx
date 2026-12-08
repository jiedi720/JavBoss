import { useStore } from '@/store'
import { useShallow } from 'zustand/react/shallow'
import { useState, useCallback, useEffect } from 'react'
import {
  fetchJavTagCategories,
  createJavTag,
  assignJavTagsCategory,
  organizeJavTags,
  createJavTagCategory,
  reorderJavTagCategories,
  renameJavTagCategory,
  deleteJavTagCategory,
  renameJavTag,
  deleteJavTag,
  setJavTagColor,
  setJavTagCategoryLock,
  listJavTagSnapshots,
  createJavTagSnapshot,
  restoreJavTagSnapshot,
  deleteJavTagSnapshot,
  setJavTagsColor,
  reorderJavTags,
  mergeJavTags,
  listJavTagMergeLogs,
  undoJavTagMerge,
  listJavTagAliases,
  addJavTagAliases,
  deleteJavTagAlias,
} from '@/features/jav/api'
import JavTagModal from '@/features/tags/components/JavTagModal'

export default function JavTagManager({ open, onClose, displayJavTagOptions, applyJavTagFilter }) {
  const { loadJavTags } = useStore(useShallow((s) => ({ loadJavTags: s.loadJavTags })))
  const [javTagCategories, setJavTagCategories] = useState([])
  const [javTagAliases, setJavTagAliases] = useState([])
  const loadJavTagCategories = useCallback(async () => {
    const categories = await fetchJavTagCategories()
    setJavTagCategories(Array.isArray(categories) ? categories : [])
    return categories
  }, [])
  useEffect(() => {
    loadJavTagCategories().catch(() => setJavTagCategories([]))
  }, [loadJavTagCategories])
  useEffect(() => {
    listJavTagAliases()
      .then((rows) => setJavTagAliases(Array.isArray(rows) ? rows : []))
      .catch(() => setJavTagAliases([]))
  }, [open, javTagCategories])
  return (
    <JavTagModal
      open={open}
      onClose={onClose}
      tags={displayJavTagOptions}
      categories={javTagCategories}
      tagAliases={javTagAliases}
      onApplyTagFilter={applyJavTagFilter}
      onCreateTag={async (name, categoryId) => {
        const tag = await createJavTag(name)
        await assignJavTagsCategory([tag.id], categoryId)
        await loadJavTags({ force: true })
        return tag
      }}
      onOrganizeTags={async () => {
        const result = await organizeJavTags()
        await Promise.all([loadJavTags({ force: true }), loadJavTagCategories()])
        return result
      }}
      onReorderTags={async (tagIds) => {
        await reorderJavTags(tagIds)
        await loadJavTags({ force: true })
      }}
      onMergeTags={async (tagIds, targetTagId) => {
        const entry = await mergeJavTags(tagIds, targetTagId)
        await loadJavTags({ force: true })
        return entry
      }}
      onListMergeLogs={listJavTagMergeLogs}
      onUndoMerge={async (logId) => {
        await undoJavTagMerge(logId)
        await loadJavTags({ force: true })
      }}
      onSetTagColor={async (tagId, color) => {
        await setJavTagColor(tagId, color)
        await loadJavTags({ force: true })
      }}
      onSetTagColors={async (tagIds, color) => {
        await setJavTagsColor(tagIds, color)
        await loadJavTags({ force: true })
      }}
      onListAliases={listJavTagAliases}
      onAddAliases={async (tagId, aliases) => {
        const result = await addJavTagAliases(tagId, aliases)
        await loadJavTags({ force: true })
        return result
      }}
      onDeleteAlias={async (aliasId) => {
        await deleteJavTagAlias(aliasId)
      }}
      onCreateCategory={async (name) => {
        const category = await createJavTagCategory(name)
        await loadJavTagCategories()
        return category
      }}
      onListSnapshots={listJavTagSnapshots}
      onCreateSnapshot={async (name) => createJavTagSnapshot(name)}
      onRestoreSnapshot={async (id) => {
        await restoreJavTagSnapshot(id)
        await loadJavTags({ force: true })
      }}
      onDeleteSnapshot={async (id) => {
        await deleteJavTagSnapshot(id)
      }}
      onSetCategoryLocked={async (categoryId, locked) => {
        await setJavTagCategoryLock(categoryId, locked)
        await loadJavTagCategories()
      }}
      onReorderCategories={async (categoryIds) => {
        await reorderJavTagCategories(categoryIds)
        await loadJavTagCategories()
      }}
      onRenameCategory={async (id, name) => {
        await renameJavTagCategory(id, name)
        await Promise.all([loadJavTags({ force: true }), loadJavTagCategories()])
      }}
      onDeleteCategory={async (id) => {
        await deleteJavTagCategory(id)
        await Promise.all([loadJavTags({ force: true }), loadJavTagCategories()])
      }}
      onAssignCategory={async (tagIds, categoryId) => {
        await assignJavTagsCategory(tagIds, categoryId)
        await Promise.all([loadJavTags({ force: true }), loadJavTagCategories()])
      }}
      onRenameTag={async (id, name) => {
        await renameJavTag(id, name)
        useStore.getState().updateQuery((state) => {
          const options = Array.isArray(state.javTagOptions) ? state.javTagOptions : []
          const items = Array.isArray(state.javItems) ? state.javItems : []
          const nextOptions = options.map((tag) => (tag.id === id ? { ...tag, name } : tag))
          const nextItems = items.map((item) => {
            if (!Array.isArray(item.tags)) return item
            const nextTags = item.tags.map((tag) => (tag.id === id ? { ...tag, name } : tag))
            return nextTags === item.tags ? item : { ...item, tags: nextTags }
          })
          return { javTagOptions: nextOptions, javItems: nextItems }
        })
        await loadJavTags()
      }}
      onDeleteTag={async (tag) => {
        const id = typeof tag === 'object' ? tag?.id : tag
        if (!id) return
        await deleteJavTag(id)
        useStore.getState().updateQuery((state) => {
          const nextOptions = Array.isArray(state.javTagOptions)
            ? state.javTagOptions.filter((item) => item.id !== id)
            : state.javTagOptions
          const nextItems = Array.isArray(state.javItems)
            ? state.javItems.map((item) => {
                if (!Array.isArray(item.tags)) return item
                const nextTags = item.tags.filter((tagItem) => tagItem.id !== id)
                return nextTags === item.tags ? item : { ...item, tags: nextTags }
              })
            : state.javItems
          const nextFilters = Array.isArray(state.javTags)
            ? state.javTags.filter((tagId) => tagId !== id)
            : state.javTags
          return { javTagOptions: nextOptions, javItems: nextItems, javTags: nextFilters }
        })
        await loadJavTags()
      }}
    />
  )
}
