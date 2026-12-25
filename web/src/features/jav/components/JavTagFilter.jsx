import { useEffect, useId, useMemo, useState } from 'react'
import { Button, Popover } from '@mui/material'
import LocalOfferOutlinedIcon from '@mui/icons-material/LocalOfferOutlined'
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded'
import { useShallow } from 'zustand/react/shallow'
import { useStore } from '@/store'
import { directoryScopeKey, javQuery } from '@/query/listQueries'
import { fetchJavTagFilterOptions, fetchJavTagCategories } from '@/features/jav/api'
import TagBar from '@/features/tags/components/TagBar'
import {
  withDefaultTagCategory,
  groupTagsByCategory,
  JAV_TAG_CATEGORY_ENGLISH_LABELS,
} from '@/features/tags/tagCategories'
import { isUserJavTag } from '@/constants/jav'
import { configFlag } from '@/utils/config'
import { getJavTagDisplayName } from '@/utils/javTag'
import { getErrorMessage } from '@/utils/errors'
import { zh } from '@/utils/i18n'

function TagPicker({ queryKey, scopeKey, showSimplified, onApply, onClose }) {
  const pins = useStore((state) => state.pinnedFilters?.jav || {})
  const pinnedTagIds = useMemo(() => {
    const ids = []
    for (const values of Object.values(pins)) {
      for (const tagId of values?.tagIds || []) ids.push(Number(tagId))
    }
    return ids.filter((id) => Number.isFinite(id))
  }, [pins])
  const query = useMemo(() => JSON.parse(queryKey), [queryKey])
  const [selectedIds, setSelectedIds] = useState(query.tagIds)
  const [tags, setTags] = useState([])
  const [categories, setCategories] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [favError, setFavError] = useState('')
  // 只在打开弹窗或外部筛选条件变化时加载一次数量；弹窗内勾选只切换选中状态，
  // 不再按已选标签重算并隐藏兄弟标签，避免点一个标签就像进了二级筛选。
  const updating = !error && loading

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    Promise.all([
      fetchJavTagFilterOptions({ ...query, tagIds: query.tagIds, signal: controller.signal }),
      fetchJavTagCategories({ signal: controller.signal }),
    ])
      .then(([items, tagCategories]) => {
        if (controller.signal.aborted) return
        setTags(Array.isArray(items) ? items : [])
        setCategories(tagCategories)
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(getErrorMessage(err))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [query, scopeKey, retry])

  // Match TagManagementModal's tag ordering exactly: sort_order (non-zero first),
  // then count descending, then name and id. Zero-count tags stay hidden per filter rule.
  const visibleTags = useMemo(() => {
    const sorted = tags.filter((tag) => Number(tag.count) > 0).slice()
    sorted.sort((a, b) => {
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
    })
    return sorted.map((tag) => ({ ...tag, name: getJavTagDisplayName(tag, showSimplified) }))
  }, [tags, showSimplified])

  const categoryGroups = useMemo(
    () => groupTagsByCategory(visibleTags, withDefaultTagCategory(categories)),
    [visibleTags, categories]
  )

  return (
    <search>
      <form
        aria-label={zh('标签筛选', 'Tag filter')}
        className="flex max-h-[80dvh] w-[60rem] max-w-[calc(100vw-2rem)] flex-col text-sm"
        onSubmit={(event) => {
          event.preventDefault()
          if (updating || error) return
          onApply(selectedIds)
          onClose()
        }}
      >
        <div className="flex flex-wrap items-center gap-3 border-b border-gray-200 px-4 py-3 text-xs text-slate-600 dark:border-ui-border dark:text-ui-secondary">
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              title={zh('自定义标签支持自定义颜色', 'Custom tags can have custom colors')}
              className="h-2.5 w-2.5 rounded-full border-0"
              style={{
                background:
                  'conic-gradient(from 20deg, #ec4899, #a855f7, #38bdf8, #f59e0b, #ec4899)',
              }}
            />
            {zh('自定义标签', 'Custom tags')}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-full border border-orange-200 bg-orange-100 dark:border-orange-300 dark:bg-orange-300"
            />
            {zh('刮削标签', 'Scraped tags')}
          </span>
        </div>
        <div
          className="jav-tag-filter-list min-h-0 flex-1 overflow-y-auto overscroll-contain p-4"
          aria-busy={updating}
        >
          {error ? (
            <div className="p-3">
              <p role="alert" className="text-red-600">
                {error}
              </p>
              <Button type="button" onClick={() => setRetry((value) => value + 1)}>
                {zh('重试', 'Retry')}
              </Button>
            </div>
          ) : null}
          {visibleTags.length > 0 ? (
            <div className="space-y-5">
              {categoryGroups
                .filter((group) => group.tags.length > 0)
                .map((group) => (
                  <fieldset key={group.category} className="min-w-0">
                    <legend className="mb-2 text-sm font-semibold text-slate-800 dark:text-ui-text">
                      {group.category
                        ? zh(
                            group.category,
                            JAV_TAG_CATEGORY_ENGLISH_LABELS[group.category] || group.category
                          )
                        : zh('默认分类', 'Default')}
                    </legend>
                    <TagBar
                      tags={group.tags}
                      multiSelect
                      selectedIds={selectedIds}
                      variant="neumorphic"
                      isTagDisabled={(tag) =>
                        pinnedTagIds.includes(tag.id) ||
                        (!selectedIds.includes(tag.id) && (updating || Boolean(error)))
                      }
                      tagClassName={(tag) =>
                        isUserJavTag(tag) ? 'skeuo-tag--user' : 'skeuo-tag--scraped'
                      }
                      onSelect={(id) =>
                        setSelectedIds((ids) =>
                          ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id]
                        )
                      }
                      onToggleFavorite={(tag) => {
                        const next = !tag.is_favorite
                        setFavError('')
                        setTags((current) =>
                          current.map((item) =>
                            item.id === tag.id ? { ...item, is_favorite: next } : item
                          )
                        )
                        useStore
                          .getState()
                          .setJavTagFavorite(tag.id, next)
                          .catch((err) => {
                            setTags((current) =>
                              current.map((item) =>
                                item.id === tag.id ? { ...item, is_favorite: !next } : item
                              )
                            )
                            setFavError(getErrorMessage(err))
                          })
                      }}
                    />
                  </fieldset>
                ))}
            </div>
          ) : !error ? (
            <p role="status" className="p-3 text-gray-500">
              {updating ? zh('加载中…', 'Loading…') : zh('暂无标签', 'No tags')}
            </p>
          ) : null}
        </div>
        {favError ? (
          <p role="alert" className="px-3 pt-2 text-xs text-red-600 dark:text-red-400">
            {favError}
          </p>
        ) : null}
        <div className="flex items-center justify-between gap-2 border-t border-gray-200 p-3 dark:border-ui-border">
          <Button type="button" size="small" onClick={() => setSelectedIds(pinnedTagIds)}>
            {zh('清空选择', 'Clear selection')}
          </Button>
          <span role="status" className="text-xs text-gray-500 dark:text-ui-faint">
            {updating && tags.length > 0 ? zh('更新数量中…', 'Updating counts…') : ''}
          </span>
          <Button
            type="submit"
            variant="contained"
            size="small"
            disabled={updating || Boolean(error)}
          >
            {zh('查找', 'Search')}
            {selectedIds.length ? ` (${selectedIds.length})` : ''}
          </Button>
        </div>
      </form>
    </search>
  )
}

export default function JavTagFilter({ onApply }) {
  const { queryKey, scopeKey, showSimplified } = useStore(
    useShallow((state) => ({
      queryKey: JSON.stringify(javQuery(state)),
      scopeKey: directoryScopeKey(state),
      showSimplified: configFlag(state.config?.jav_tag_show_simplified),
    }))
  )
  const [anchorEl, setAnchorEl] = useState(null)
  const id = useId()
  const selectedCount = JSON.parse(queryKey).tagIds.length
  const close = () => setAnchorEl(null)

  return (
    <>
      <button
        type="button"
        className={`filter-action-button ${selectedCount ? 'filter-action-button--active' : ''}`}
        aria-label={zh('标签', 'Tags')}
        title={zh('标签', 'Tags')}
        aria-haspopup="dialog"
        aria-expanded={Boolean(anchorEl)}
        aria-controls={anchorEl ? id : undefined}
        onClick={(event) => setAnchorEl(event.currentTarget)}
      >
        <LocalOfferOutlinedIcon fontSize="small" />
        {selectedCount ? <span>{selectedCount}</span> : null}
        <ExpandMoreRoundedIcon fontSize="small" />
      </button>
      <Popover
        disableScrollLock
        open={Boolean(anchorEl)}
        anchorEl={anchorEl}
        onClose={close}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 120 }}
        slotProps={{
          paper: {
            id,
            role: 'dialog',
            'aria-label': zh('标签筛选', 'Tag filter'),
            sx: {
              mt: 1.5,
              overflow: 'visible',
              border: '1px solid',
              borderColor: 'divider',
              '&::before': {
                content: '""',
                position: 'absolute',
                top: 0,
                left: 144,
                width: 12,
                height: 12,
                bgcolor: 'background.paper',
                borderTop: '1px solid',
                borderLeft: '1px solid',
                borderColor: 'divider',
                transform: 'translateY(-50%) rotate(45deg)',
                pointerEvents: 'none',
              },
            },
          },
        }}
      >
        {anchorEl ? (
          <TagPicker
            key={queryKey}
            queryKey={queryKey}
            scopeKey={scopeKey}
            showSimplified={showSimplified}
            onApply={onApply}
            onClose={close}
          />
        ) : null}
      </Popover>
    </>
  )
}
