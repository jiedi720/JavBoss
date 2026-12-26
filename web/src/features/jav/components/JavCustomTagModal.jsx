import { useStore } from '@/store'
import SearchInput from '@/shared/ui/SearchInput'
import { useState, useMemo, useEffect } from 'react'
import { isUserJavTag } from '@/constants/jav'
import { fetchJavTagCategories } from '@/features/jav/api'
import {
  withDefaultTagCategory,
  groupTagsByCategory,
  compareJavTags,
} from '@/features/tags/tagCategories'
import {
  mergeOptionsById,
  filterOptionsByName,
  optionsByIds,
  SelectedChip,
} from '@/features/jav/components/JavEditorFields'
import { zh } from '@/utils/i18n'
import { getErrorMessage } from '@/utils/errors'
import AppModal from '@/shared/ui/AppModal'
import TagBar from '@/features/tags/components/TagBar'

export function JavCustomTagModal({ open, item, onClose, onSaved }) {
  const tagOptions = useStore((state) => state.javTagOptions || [])
  const loadJavTags = useStore((state) => state.loadJavTags)
  const [selectedTagIds, setSelectedTagIds] = useState([])
  const [createdTags, setCreatedTags] = useState([])
  const [categories, setCategories] = useState([])
  const [search, setSearch] = useState('')
  const [saving, setSaving] = useState(false)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  const code = String(item?.code || '').trim()
  const currentUserTags = useMemo(
    () => (Array.isArray(item?.tags) ? item.tags.filter((tag) => isUserJavTag(tag)) : []),
    [item?.tags]
  )
  const userTagOptions = useMemo(() => tagOptions.filter((tag) => isUserJavTag(tag)), [tagOptions])
  const mergedTagOptions = useMemo(
    () => mergeOptionsById(userTagOptions, [...currentUserTags, ...createdTags]),
    [createdTags, currentUserTags, userTagOptions]
  )
  // Same category order and comparator as TagManagementModal, except favorite
  // tags are pinned to the top as a group (favorites first, then the rest;
  // both halves keep the exact management order).
  const visibleTagOptions = useMemo(() => {
    const filtered = filterOptionsByName(mergedTagOptions, search)
    const categoriesWithDefault = withDefaultTagCategory(Array.isArray(categories) ? categories : [])
    const inManagementOrder = groupTagsByCategory(filtered, categoriesWithDefault).flatMap((group) =>
      group.tags.slice().sort(compareJavTags)
    )
    return [
      ...inManagementOrder.filter((tag) => Boolean(tag?.is_favorite)),
      ...inManagementOrder.filter((tag) => !tag?.is_favorite),
    ]
  }, [categories, mergedTagOptions, search])
  const selectedTags = useMemo(
    () => optionsByIds(mergedTagOptions, selectedTagIds),
    [mergedTagOptions, selectedTagIds]
  )
  const exactMatch = useMemo(() => {
    const name = search.trim()
    if (!name) return null
    return mergedTagOptions.find((tag) => String(tag?.name || '').trim() === name) || null
  }, [mergedTagOptions, search])

  useEffect(() => {
    if (!open) return
    setSelectedTagIds(currentUserTags.map((tag) => String(tag.id)))
    setCreatedTags([])
    setSearch('')
    setSaving(false)
    setCreating(false)
    setError('')
    void loadJavTags?.({ skipUnchanged: true })
    void fetchJavTagCategories()
      .then((tagCategories) => setCategories(Array.isArray(tagCategories) ? tagCategories : []))
      .catch(() => {})
  }, [currentUserTags, loadJavTags, open])

  if (!open) return null

  const toggleTag = (tagId) => {
    const id = String(tagId)
    setSelectedTagIds((current) =>
      current.includes(id) ? current.filter((currentId) => currentId !== id) : [...current, id]
    )
    if (error) setError('')
  }

  const addCustomTag = async () => {
    const name = search.trim()
    if (!name || creating || saving) return
    if (exactMatch?.id) {
      const id = String(exactMatch.id)
      setSelectedTagIds((current) => (current.includes(id) ? current : [...current, id]))
      setSearch('')
      return
    }

    setCreating(true)
    setError('')
    try {
      const created = await useStore.getState().createJavTag(name)
      if (!created?.id) throw new Error(zh('创建自定义标签失败', 'Failed to create custom tag'))
      setCreatedTags((current) => mergeOptionsById(current, [created]))
      setSelectedTagIds((current) => [...new Set([...current, String(created.id)])])
      setSearch('')
    } catch (createError) {
      setError(getErrorMessage(createError))
    } finally {
      setCreating(false)
    }
  }

  const handleSave = async () => {
    const javID = Number(item?.id)
    if (!Number.isFinite(javID) || javID <= 0) {
      setError(zh('缺少 JAV ID', 'Missing JAV ID'))
      return
    }

    setSaving(true)
    setError('')
    try {
      // 保存走 store：标签变化可能让这张卡不再属于当前筛选，需要重排列表
      const updated = await useStore.getState().saveJavItem(javID, {
        tag_ids: selectedTagIds.map((id) => Number(id)).filter((id) => id > 0),
      })
      onSaved?.(updated)
    } catch (saveError) {
      setError(getErrorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <AppModal
      ariaLabel={zh('编辑自定义标签', 'Edit custom tags')}
      className="p-4"
      closeDisabled={saving || creating}
      contentClassName="flex max-h-[80vh] w-full max-w-lg flex-col rounded-lg bg-white dark:bg-ui-surface shadow-2xl"
      onClose={onClose}
      zIndex={1600}
    >
      <div className="flex items-start justify-between gap-3 p-5 pb-3">
        <div className="min-w-0">
          <div className="text-base font-semibold text-gray-900 dark:text-ui-text">
            {zh('编辑自定义标签', 'Edit custom tags')}
          </div>
          {code ? (
            <div className="mt-1 truncate text-xs text-gray-500 dark:text-ui-faint">{code}</div>
          ) : null}
        </div>
        <button
          type="button"
          className="rounded px-2 py-1 text-xl leading-none text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-ui-faint dark:hover:bg-ui-hover dark:hover:text-ui-text"
          onClick={onClose}
          disabled={saving || creating}
          aria-label={zh('关闭', 'Close')}
        >
          ×
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 pb-5">
        {selectedTags.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {selectedTags.map((tag) => (
              <SelectedChip
                key={tag.id}
                label={tag.name}
                disabled={saving || creating}
                onRemove={() => toggleTag(tag.id)}
              />
            ))}
          </div>
        ) : null}
        <div className="flex items-center gap-2">
          <SearchInput
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              if (error) setError('')
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
              event.preventDefault()
              void addCustomTag()
            }}
            placeholder={zh('搜索或输入新的自定义标签', 'Search or enter a new custom tag')}
            className="form-field min-w-0 flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            disabled={saving || creating}
          />
          {search.trim() ? (
            <button
              type="button"
              className="shrink-0 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-ui-primary-hover hover:bg-blue-100 disabled:cursor-wait disabled:opacity-60 dark:border-ui-blue-border dark:bg-ui-blue-surface dark:text-blue-300 dark:hover:bg-ui-blue-hover"
              onClick={() => void addCustomTag()}
              disabled={saving || creating}
            >
              {creating
                ? zh('创建中...', 'Creating...')
                : exactMatch
                  ? zh('选择', 'Select')
                  : zh('创建', 'Create')}
            </button>
          ) : null}
        </div>
        <div className="max-h-64 overflow-y-auto rounded-md border border-gray-200 p-2 dark:border-ui-border">
          {visibleTagOptions.length > 0 ? (
            <TagBar
              tags={visibleTagOptions}
              multiSelect
              selectedIds={selectedTagIds.map(Number)}
              variant="neumorphic"
              tagClassName={() => 'skeuo-tag--user'}
              onSelect={(id) => {
                if (saving || creating) return
                toggleTag(id)
              }}
              onToggleFavorite={(tag) => {
                const next = !tag.is_favorite
                void useStore
                  .getState()
                  .setJavTagFavorite(tag.id, next)
                  .catch((favError) => setError(getErrorMessage(favError)))
              }}
            />
          ) : (
            <div className="px-2 py-4 text-center text-sm text-gray-500 dark:text-ui-faint">
              {search.trim()
                ? zh('没有匹配标签，可直接创建', 'No matching tags; create it directly')
                : zh('暂无自定义标签', 'No custom tags')}
            </div>
          )}
        </div>
        {error ? <div className="text-sm text-red-600 dark:text-red-300">{error}</div> : null}
      </div>
      <div className="flex justify-end gap-2 border-t border-gray-200 p-5 dark:border-ui-border">
        <button
          type="button"
          className="rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover"
          onClick={onClose}
          disabled={saving || creating}
        >
          {zh('取消', 'Cancel')}
        </button>
        <button
          type="button"
          className={`rounded-md px-4 py-2 text-sm font-medium text-white ${
            saving ? 'cursor-wait bg-blue-400' : 'bg-ui-primary hover:bg-ui-primary-hover'
          }`}
          onClick={() => void handleSave()}
          disabled={saving || creating}
        >
          {saving ? zh('保存中...', 'Saving...') : zh('保存', 'Save')}
        </button>
      </div>
    </AppModal>
  )
}
