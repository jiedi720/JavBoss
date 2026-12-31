import Tooltip from '@/shared/ui/Tooltip'
import { useEffect, useMemo, useState } from 'react'
import { Button, IconButton, InputAdornment, MenuItem, TextField } from '@mui/material'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined'
import AutoFixHighOutlinedIcon from '@mui/icons-material/AutoFixHighOutlined'
import ChecklistOutlinedIcon from '@mui/icons-material/ChecklistOutlined'
import DriveFileMoveOutlinedIcon from '@mui/icons-material/DriveFileMoveOutlined'
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined'
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined'
import LabelOutlinedIcon from '@mui/icons-material/LabelOutlined'
import PaletteOutlinedIcon from '@mui/icons-material/PaletteOutlined'
import LockOutlinedIcon from '@mui/icons-material/LockOutlined'
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined'
import MergeTypeOutlinedIcon from '@mui/icons-material/MergeTypeOutlined'
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined'
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import StarRoundedIcon from '@mui/icons-material/StarRounded'
import StarBorderRoundedIcon from '@mui/icons-material/StarBorderRounded'
import { useStore } from '@/store'

import AppModal from '@/shared/ui/AppModal'
import SortableList from '@/shared/ui/SortableList'
import TagBar from '@/features/tags/components/TagBar'
import { withDefaultTagCategory, groupTagsByCategory, compareJavTags } from '@/features/tags/tagCategories'
import { zh } from '@/utils/i18n'
import { javTagSearchText } from '@/utils/javTag'
import { getErrorMessage } from '@/utils/errors'

const compactButtonSx = {
  minHeight: 28,
  px: 1.25,
  py: 0.25,
  fontSize: '0.75rem',
  lineHeight: 1.25,
  '& .MuiButton-startIcon': {
    marginRight: 0.5,
    '& svg': {
      fontSize: 16,
    },
  },
}

const footerButtonSx = {
  ...compactButtonSx,
  color: 'var(--theme-secondary, #475569)',
  backgroundColor: 'var(--theme-surface, #fff)',
  borderColor: 'var(--theme-border, #cbd5e1)',
  '&:hover': {
    color: 'var(--theme-text, #1e293b)',
    backgroundColor: 'var(--theme-canvas, #f8fafc)',
    borderColor: 'var(--theme-border, #94a3b8)',
  },
}

const editButtonSx = {
  ...compactButtonSx,
  color: '#fff',
  backgroundColor: 'var(--theme-hover, #334155)',
  '&:hover': { backgroundColor: 'var(--theme-border, #1e293b)' },
}

const exitButtonSx = {
  ...compactButtonSx,
  color: 'var(--theme-faint, #64748b)',
  '&:hover': {
    backgroundColor: 'var(--theme-muted, #e2e8f0)',
    color: 'var(--theme-secondary, #334155)',
  },
}

const DEFAULT_CATEGORY_ID = 0
const DEFAULT_CATEGORY_VALUE = '__default'

const categoryDisplayName = (category) =>
  category?.is_default ? zh('默认分类', 'Default') : String(category?.name || '')

const allTagsEditable = () => true

export default function TagManagementModal({
  open,
  onClose,
  tags,
  categories = [],
  onApplyTagFilter,
  onCreateTag,
  onOrganizeTags,
  onCreateCategory,
  onReorderTags,
  onReorderCategories,
  onRenameCategory,
  onDeleteCategory,
  onAssignCategory,
  onRenameTag,
  onDeleteTag,
  onMergeTags,
  onListMergeLogs,
  onUndoMerge,
  onListAliases,
  onAddAliases,
  onDeleteAlias,
  onSetTagColor,
  onSetTagColors,
  tagAliases = [],
  onSetCategoryLocked,
  onListSnapshots,
  onCreateSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
  isTagEditable = allTagsEditable,
  tagClassName = () => '',
  tagLegend = [],
  editModeMessage = '',
  categoryEnglishLabels = {},
  formatOrganizeResult = () => '',
  organizeButtonTitle = '',
  organizeConfirmMessage = '',
  organizeButtonLabel = zh('自动整理分类', 'Auto organize categories'),
  organizingButtonLabel = zh('整理分类中…', 'Organizing categories...'),
}) {
  const [createOpen, setCreateOpen] = useState(false)
  const [newTagName, setNewTagName] = useState('')
  const [newTagCategoryValue, setNewTagCategoryValue] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')
  const [renameOpen, setRenameOpen] = useState(false)
  const [renameTagId, setRenameTagId] = useState(null)
  const [renameOriginalName, setRenameOriginalName] = useState('')
  const [renameTagName, setRenameTagName] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [renameError, setRenameError] = useState('')
  const [editMode, setEditMode] = useState(false)
  const [hoverTagId, setHoverTagId] = useState(null)
  const [multiSelect, setMultiSelect] = useState(false)
  const [selectedTagIds, setSelectedTagIds] = useState([])
  const [dragTagIds, setDragTagIds] = useState([])
  const [dragOverTagId, setDragOverTagId] = useState(null)
  const [dropCategoryName, setDropCategoryName] = useState(null)
  const [batchError, setBatchError] = useState('')
  const javTagOptionsForFav = useStore((state) => state.javTagOptions)
  const setJavTagFavoriteInStore = useStore((state) => state.setJavTagFavorite)
  const [favBusyId, setFavBusyId] = useState(null)
  const favoriteTagIds = useMemo(
    () =>
      new Set(
        (Array.isArray(javTagOptionsForFav) ? javTagOptionsForFav : [])
          .filter((item) => item?.is_favorite)
          .map((item) => Number(item.id))
      ),
    [javTagOptionsForFav]
  )
  const [deletingId, setDeletingId] = useState(null)
  const [batchDeleting, setBatchDeleting] = useState(false)
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false)
  const [organizing, setOrganizing] = useState(false)
  const [actionMessage, setActionMessage] = useState('')
  const [categoryManageOpen, setCategoryManageOpen] = useState(false)
  const [localCategories, setLocalCategories] = useState([])
  const [newCategoryName, setNewCategoryName] = useState('')
  const [categoryEditingId, setCategoryEditingId] = useState(null)
  const [categoryEditingName, setCategoryEditingName] = useState('')
  const [categoryBusyId, setCategoryBusyId] = useState(null)
  const [categoryError, setCategoryError] = useState('')
  const [batchCategoryValue, setBatchCategoryValue] = useState('')
  const [batchNewCategoryName, setBatchNewCategoryName] = useState('')
  const [batchCreateCategoryOpen, setBatchCreateCategoryOpen] = useState(false)
  const [batchCreateCategoryError, setBatchCreateCategoryError] = useState('')
  const [batchCreatingCategory, setBatchCreatingCategory] = useState(false)
  const [batchCategoryOpen, setBatchCategoryOpen] = useState(false)
  const [assigningCategory, setAssigningCategory] = useState(false)
  // 标签归一：把多种写法合并到一个标签（源名字自动变别名，后续刮削自动归过去）
  const [mergeOpen, setMergeOpen] = useState(false)
  const [mergeTargetId, setMergeTargetId] = useState(null)
  const [merging, setMerging] = useState(false)
  const [mergeError, setMergeError] = useState('')
  // 别名维护
  const [aliasOpen, setAliasOpen] = useState(false)
  const [aliasTag, setAliasTag] = useState(null)
  const [aliasRows, setAliasRows] = useState([])
  const [aliasInput, setAliasInput] = useState('')
  const [aliasBusy, setAliasBusy] = useState(false)
  const [aliasError, setAliasError] = useState('')
  const [aliasNotice, setAliasNotice] = useState('')
  // 自定义标签颜色
  const [colorTag, setColorTag] = useState(null)
  const [colorValue, setColorValue] = useState('')
  const [colorSaving, setColorSaving] = useState(false)
  const [colorError, setColorError] = useState('')
  const [colorBatchIds, setColorBatchIds] = useState(null)
  // 标签快照（保存/恢复整套标签状态）
  const [snapshotsOpen, setSnapshotsOpen] = useState(false)
  const [snapshots, setSnapshots] = useState([])
  const [snapshotsBusy, setSnapshotsBusy] = useState(false)
  const [snapshotError, setSnapshotError] = useState('')
  const [snapshotName, setSnapshotName] = useState('')
  const [snapshotActionId, setSnapshotActionId] = useState(null)
  const [confirmRestoreId, setConfirmRestoreId] = useState(null)
  // 合并记录（可撤销）
  const [mergeLogsOpen, setMergeLogsOpen] = useState(false)
  const [mergeLogs, setMergeLogs] = useState([])
  const [mergeLogsBusy, setMergeLogsBusy] = useState(false)
  const [undoingLogId, setUndoingLogId] = useState(null)
  const [mergeLogsError, setMergeLogsError] = useState('')

  const categoriesWithDefault = useMemo(() => withDefaultTagCategory(categories), [categories])

  useEffect(() => {
    setLocalCategories(categoriesWithDefault)
  }, [categoriesWithDefault])

  useEffect(() => {
    if (createOpen && !newTagCategoryValue) {
      setNewTagCategoryValue(DEFAULT_CATEGORY_VALUE)
    }
  }, [createOpen, newTagCategoryValue])

  const handleTagClick = (tagId) => {
    onApplyTagFilter?.([tagId])
    onClose()
  }

  useEffect(() => {
    if (!open) {
      setCreateOpen(false)
      setNewTagName('')
      setNewTagCategoryValue('')
      setCreating(false)
      setCreateError('')
      setRenameOpen(false)
      setRenameTagId(null)
      setRenameOriginalName('')
      setRenameTagName('')
      setRenaming(false)
      setRenameError('')
      setEditMode(false)
      setHoverTagId(null)
      setMultiSelect(false)
      setSelectedTagIds([])
      setBatchError('')
      setDeletingId(null)
      setOrganizing(false)
      setActionMessage('')
      setCategoryManageOpen(false)
      setNewCategoryName('')
      setCategoryEditingId(null)
      setCategoryEditingName('')
      setCategoryBusyId(null)
      setCategoryError('')
      setBatchCategoryValue('')
      setBatchNewCategoryName('')
      setBatchCreateCategoryOpen(false)
      setBatchCreateCategoryError('')
      setBatchCreatingCategory(false)
      setBatchCategoryOpen(false)
      setAssigningCategory(false)
    }
  }, [open])

  const handleStartRename = (tag) => {
    if (!isTagEditable(tag)) return
    setRenameOpen(true)
    setRenameTagId(tag.id)
    setRenameOriginalName(tag.name || '')
    setRenameTagName(tag.name || '')
    setRenameError('')
    setRenaming(false)
  }

  const handleCloseRename = () => {
    setRenameOpen(false)
    setRenameTagId(null)
    setRenameOriginalName('')
    setRenameTagName('')
    setRenameError('')
    setRenaming(false)
  }

  const handleBatchDelete = async () => {
    const count = selectedIds.length
    if (batchDeleting || !count) return
    setBatchDeleteOpen(false)
    setBatchDeleting(true)
    setBatchError('')
    setActionMessage('')
    try {
      const selectedTags = (tags || []).filter(
        (tag) => selectedIds.includes(Number(tag.id)) || selectedIds.includes(tag.id)
      )
      const list = selectedTags.length ? selectedTags : selectedIds.map((id) => ({ id }))
      for (const tag of list) {
        await onDeleteTag?.(tag)
      }
      setSelectedTagIds([])
      setActionMessage(zh(`已删除 ${count} 个标签`, `Deleted ${count} tags`))
    } catch (err) {
      setBatchError(getErrorMessage(err))
    } finally {
      setBatchDeleting(false)
    }
  }

  const handleToggleEditMode = () => {
    const nextEditMode = !editMode
    setEditMode(nextEditMode)
    setActionMessage(nextEditMode ? editModeMessage : '')
    setBatchError('')
    setHoverTagId(null)
    setMultiSelect(false)
    setSelectedTagIds([])
    setBatchCategoryValue('')
    setBatchCategoryOpen(false)
  }

  const [tagQuery, setTagQuery] = useState('')

  const aliasIndex = useMemo(() => {
    const map = new Map()
    for (const entry of tagAliases || []) {
      const tagId = Number(entry?.canonical_tag_id)
      const alias = String(entry?.alias || '').trim().toLowerCase()
      if (!tagId || !alias) continue
      if (!map.has(tagId)) map.set(tagId, [])
      map.get(tagId).push(alias)
    }
    return map
  }, [tagAliases])

  const displayTags = useMemo(() => {
    const needle = tagQuery.trim().toLowerCase()
    const visibleTags = tags.filter((tag) => {
      const count = Number(tag?.count)
      const useful = Number.isFinite(count) && count > 0
        ? true
        : // Scraped leftovers with no video are noise; keep user-created tags
          // so a freshly added one does not disappear.
          Boolean(tag?.is_user)
      if (!useful) return false
      if (!needle) return true
      if (javTagSearchText(tag).includes(needle)) return true
      // Older payloads may not carry tag.aliases yet; fall back to the alias list.
      return (aliasIndex.get(Number(tag?.id)) || []).some((alias) => alias.includes(needle))
    })
    return [...visibleTags].sort((a, b) => {
      const editableA = Boolean(isTagEditable(a))
      const editableB = Boolean(isTagEditable(b))
      if (editableA !== editableB) return editableA ? -1 : 1
      return compareJavTags(a, b)
    })
  }, [aliasIndex, isTagEditable, tagQuery, tags])

  const categoryGroups = useMemo(
    () => groupTagsByCategory(displayTags, categoriesWithDefault),
    [categoriesWithDefault, displayTags]
  )

  const toggleTagSelection = (id) => {
    setSelectedTagIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return Array.from(next)
    })
  }

  const selectedIds = useMemo(() => {
    if (selectedTagIds.length === 0) return []
    const set = new Set(selectedTagIds)
    return displayTags.filter((t) => set.has(t.id)).map((t) => t.id)
  }, [displayTags, selectedTagIds])

  const categoryUsageCounts = useMemo(() => {
    const counts = new Map()
    for (const tag of displayTags) {
      const categoryId = Number(tag?.category_id)
      const countCategoryId =
        Number.isFinite(categoryId) && categoryId > 0 ? categoryId : DEFAULT_CATEGORY_ID
      if (!Number.isFinite(countCategoryId) || countCategoryId < 0) continue
      counts.set(countCategoryId, (counts.get(countCategoryId) || 0) + 1)
    }
    return counts
  }, [displayTags])

  const handleOrganizeTags = async () => {
    if (organizing) return
    if (organizeConfirmMessage && !window.confirm(organizeConfirmMessage)) return
    setOrganizing(true)
    setBatchError('')
    setActionMessage('')
    try {
      const result = await onOrganizeTags?.()
      setActionMessage(formatOrganizeResult(result))
    } catch (err) {
      setBatchError(getErrorMessage(err))
    } finally {
      setOrganizing(false)
    }
  }

  const categoryIdByName = (name) => {
    const target = String(name || '').trim()
    const found = categoriesWithDefault.find(
      (category) => (category.is_default ? '' : String(category.name || '').trim()) === target
    )
    return found && !found.is_default ? Number(found.id) : null
  }
  const handleDropOnCategory = async (categoryName) => {
    const ids = dragTagIds
    setDragTagIds([])
    setDropCategoryName(null)
    if (ids.length === 0) return
    setBatchError('')
    setActionMessage('')
    try {
      await onAssignCategory?.(ids, categoryIdByName(categoryName))
      setActionMessage(
        zh(`已调整 ${ids.length} 个标签的分类`, `Updated the category for ${ids.length} tags`)
      )
      setSelectedTagIds([])
    } catch (err) {
      setBatchError(getErrorMessage(err))
    }
  }
  const handleAssignCategory = async () => {
    if (assigningCategory || selectedIds.length === 0 || !batchCategoryValue) return
    setAssigningCategory(true)
    setBatchError('')
    setActionMessage('')
    try {
      const categoryId =
        batchCategoryValue === DEFAULT_CATEGORY_VALUE ? null : Number(batchCategoryValue)
      await onAssignCategory?.(selectedIds, categoryId)
      setActionMessage(
        zh(
          `已调整 ${selectedIds.length} 个标签的分类`,
          `Updated the category for ${selectedIds.length} tags`
        )
      )
      setSelectedTagIds([])
      setBatchCategoryValue('')
      setBatchNewCategoryName('')
      setBatchCategoryOpen(false)
    } catch (err) {
      setBatchError(getErrorMessage(err))
    } finally {
      setAssigningCategory(false)
    }
  }

  const handleCategoryReorderCommit = async (reordered) => {
    if (categoryBusyId !== null || reordered.length === 0) return
    setCategoryBusyId('__order')
    setCategoryError('')
    try {
      await onReorderCategories?.(reordered.map((category) => category.id))
    } catch (err) {
      setLocalCategories(categoriesWithDefault)
      setCategoryError(getErrorMessage(err))
    } finally {
      setCategoryBusyId(null)
    }
  }

  const handleReorderWithinGroup = (group, targetId) => {
    const ids = group.map((tag) => Number(tag.id)).filter((id) => id > 0)
    const moving = dragTagIds.map((id) => Number(id)).filter((id) => ids.includes(id))
    if (!ids.length || !moving.length) return
    const rest = ids.filter((id) => !moving.includes(id))
    const targetIndex = rest.indexOf(Number(targetId))
    const insertAt = targetIndex < 0 ? rest.length : targetIndex
    const nextIds = [...rest.slice(0, insertAt), ...moving, ...rest.slice(insertAt)]
    if (nextIds.join(',') === ids.join(',')) return
    setDragTagIds([])
    setDragOverTagId(null)
    onReorderTags?.(nextIds)
  }

  const openAliasDialog = async (tag) => {
    if (!tag) return
    setAliasTag(tag)
    setAliasOpen(true)
    setAliasInput('')
    setAliasError('')
    setAliasNotice('')
    setAliasRows([])
    if (!onListAliases) return
    setAliasBusy(true)
    try {
      const rows = await onListAliases(tag.id)
      setAliasRows(Array.isArray(rows) ? rows : [])
    } catch (err) {
      setAliasError(getErrorMessage(err))
    } finally {
      setAliasBusy(false)
    }
  }

  const handleSubmitAliases = async () => {
    if (!aliasInput.trim() || !aliasTag || aliasBusy) return
    const names = aliasInput
      .split(/[,，、\n]/)
      .map((name) => name.trim())
      .filter(Boolean)
    if (!names.length) return
    setAliasBusy(true)
    setAliasError('')
    setAliasNotice('')
    try {
      const result = await onAddAliases?.(aliasTag.id, names)
      const rows = await onListAliases?.(aliasTag.id)
      setAliasRows(Array.isArray(rows) ? rows : [])
      const added = Number(result?.added) || 0
      const notes = []
      if (Array.isArray(result?.self_name) && result.self_name.length) {
        notes.push(
          zh(
            `与标签本名属于同一写法（繁简/大小写/标点归一后相同）：${result.self_name.join('、')}`,
            `Same spelling as tag name after normalization: ${result.self_name.join(', ')}`
          )
        )
      }
      if (Array.isArray(result?.duplicate) && result.duplicate.length) {
        notes.push(
          zh(
            `已存在或重复（繁简/大小写/空格标点归一后视为同一写法）：${result.duplicate.join('、')}`,
            `Already exists or duplicate (folded spelling): ${result.duplicate.join(', ')}`
          )
        )
      }
      if (Array.isArray(result?.invalid) && result.invalid.length) {
        notes.push(
          zh(
            `无效写法（空或纯符号）：${result.invalid.join('、')}`,
            `Invalid spelling: ${result.invalid.join(', ')}`
          )
        )
      }
      if (Array.isArray(result?.retargeted) && result.retargeted.length) {
        notes.push(
          zh(
            `已从其他标签移到此标签下：${result.retargeted.join('、')}`,
            `Moved from another tag: ${result.retargeted.join(', ')}`
          )
        )
      }
      if (added > 0) setAliasInput('')
      setAliasNotice(
        notes.join('；') ||
          (added > 0 ? '' : zh('没有可新增的内容，请换一个写法', 'Nothing new to add; try another spelling'))
      )
    } catch (err) {
      setAliasError(getErrorMessage(err))
    } finally {
      setAliasBusy(false)
    }
  }

  const openSnapshots = async () => {
    setSnapshotsOpen(true)
    setSnapshotError('')
    if (!onListSnapshots) return
    setSnapshotsBusy(true)
    try {
      const rows = await onListSnapshots()
      setSnapshots(Array.isArray(rows) ? rows : [])
    } catch (err) {
      setSnapshotError(getErrorMessage(err))
    } finally {
      setSnapshotsBusy(false)
    }
  }

  const openMergeLogs = async () => {
    setMergeLogsOpen(true)
    setMergeLogsError('')
    if (!onListMergeLogs) return
    setMergeLogsBusy(true)
    try {
      const rows = await onListMergeLogs()
      setMergeLogs(Array.isArray(rows) ? rows : [])
    } catch (err) {
      setMergeLogsError(getErrorMessage(err))
    } finally {
      setMergeLogsBusy(false)
    }
  }

  const renderTagGroup = (group) => {
    // 编辑态自己带勾选框，走下面的编辑渲染；只有「多选查找」才换成纯勾选渲染。
    if (multiSelect && !editMode) {
      return (
        <TagBar
          tags={group}
          onToggle={handleTagClick}
          multiSelect={multiSelect}
          selectedIds={selectedTagIds}
          variant="neumorphic"
          tagClassName={tagClassName}
          onSelect={toggleTagSelection}
        />
      )
    }

    return (
      <div className="flex flex-wrap gap-2">
        {group.map((t) => {
          const count = Number.isFinite(t.count) ? t.count : null
          const canRename = isTagEditable(t)
          const tagColor = String(t?.color || '').trim()
          const showDelete = editMode && canRename
          const baseTagClass = tagClassName(t)
          const interactiveTagClass = editMode
            ? canRename
              ? hoverTagId === t.id
                ? 'skeuo-tag--active'
                : 'skeuo-tag--editing'
              : ''
            : 'skeuo-tag--button'
          return (
            <div
              key={`${t.id}-${t.provider || 0}`}
              draggable
              onDragStart={(event) => {
                setDragTagIds(selectedTagIds.includes(t.id) ? selectedIds : [t.id])
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', String(t.id))
              }}
              onDragEnd={() => {
                setDragTagIds([])
                setDropCategoryName(null)
                setDragOverTagId(null)
              }}
              onDragOver={(event) => {
                if (dragTagIds.length === 0) return
                const groupIds = group.map((item) => Number(item.id))
                // 跨分类拖拽留给外层的分类投放区处理
                if (!dragTagIds.some((id) => groupIds.includes(Number(id)))) return
                if (dragTagIds.length === 1 && Number(dragTagIds[0]) === Number(t.id)) return
                event.preventDefault()
                event.stopPropagation()
                event.dataTransfer.dropEffect = 'move'
                if (dragOverTagId !== t.id) setDragOverTagId(t.id)
              }}
              onDragLeave={() => {
                setDragOverTagId((prev) => (prev === t.id ? null : prev))
              }}
              onDrop={(event) => {
                if (dragTagIds.length === 0) return
                const groupIds = group.map((item) => Number(item.id))
                const withinGroup = dragTagIds.some((id) => groupIds.includes(Number(id)))
                event.preventDefault()
                event.stopPropagation()
                if (!withinGroup) {
                  // 拖到别的分类的标签上：按“移入该分类”处理
                  handleDropOnCategory(String(t.category || '').trim())
                  return
                }
                handleReorderWithinGroup(group, t.id)
              }}
              className={`skeuo-tag skeuo-tag--main-button group/tag ${baseTagClass} ${
                tagColor ? 'skeuo-tag--custom-color' : ''
              } ${interactiveTagClass} ${
                editMode && selectedTagIds.includes(t.id) ? 'skeuo-tag--selected' : ''
              } ${dragOverTagId === t.id ? 'ring-2 ring-ui-primary' : ''} ${
                favoriteTagIds.has(Number(t.id)) || t.is_favorite ? 'skeuo-tag--fav' : ''
              }`}
              style={tagColor ? { '--tag-color': tagColor } : undefined}
              onMouseEnter={() => {
                if (editMode) setHoverTagId(t.id)
              }}
              onMouseLeave={() => {
                if (editMode) setHoverTagId((prev) => (prev === t.id ? null : prev))
              }}
            >
              {editMode && (
                <input
                  type="checkbox"
                  checked={selectedTagIds.includes(t.id)}
                  onChange={() => toggleTagSelection(t.id)}
                  onClick={(event) => event.stopPropagation()}
                  onMouseDown={(event) => event.stopPropagation()}
                  aria-label={zh(`选择标签：${t.name}`, `Select tag: ${t.name}`)}
                  className="skeuo-tag-check ml-1.5 h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-slate-900 focus:ring-slate-400 dark:border-ui-border dark:text-ui-text dark:focus:ring-ui-border"
                />
              )}
              <Tooltip
                arrow
                describeChild
                disableInteractive
                placement="top"
                title={
                  editMode && canRename
                    ? zh(`单击重命名：${t.name}`, `Click to rename: ${t.name}`)
                    : ''
                }
              >
                <div
                  role="button"
                  tabIndex={0}
                  className="skeuo-tag-main flex min-w-0 cursor-pointer items-center gap-2 text-left"
                  onClick={() => {
                    if (editMode) {
                      if (canRename) handleStartRename(t)
                      return
                    }
                    handleTagClick(t.id)
                  }}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      if (editMode) {
                        if (canRename) handleStartRename(t)
                        return
                      }
                      handleTagClick(t.id)
                    }
                  }}
                >
                  <span className="inline-flex min-w-0 items-center">
                    <span className="skeuo-tag-label">{t.name}</span>
{!editMode && (
                      <button
                        type="button"
                        title={
                          favoriteTagIds.has(Number(t.id)) || t.is_favorite
                            ? zh('取消收藏标签', 'Unfavorite tag')
                            : zh('收藏标签', 'Favorite tag')
                        }
                        aria-label={
                          favoriteTagIds.has(Number(t.id)) || t.is_favorite
                            ? zh(`取消收藏标签：${t.name}`, `Unfavorite tag: ${t.name}`)
                            : zh(`收藏标签：${t.name}`, `Favorite tag: ${t.name}`)
                        }
                        aria-pressed={favoriteTagIds.has(Number(t.id)) || Boolean(t.is_favorite)}
                        data-testid={`tag-fav-btn-${t.id}`}
                        disabled={favBusyId === t.id}
                        onMouseDown={(event) => {
                          event.preventDefault()
                          event.stopPropagation()
                        }}
                        onClick={(event) => {
                          event.preventDefault()
                          event.stopPropagation()
                          void (async () => {
                            if (favBusyId === t.id) return
                            const currentFav = favoriteTagIds.has(Number(t.id)) || Boolean(t.is_favorite)
                            setFavBusyId(t.id)
                            setBatchError('')
                            try {
                              await setJavTagFavoriteInStore(t.id, !currentFav)
                            } catch (err) {
                              setBatchError(getErrorMessage(err))
                            } finally {
                              setFavBusyId(null)
                            }
                          })()
                        }}
                        onDoubleClick={(event) => event.stopPropagation()}
                        className={`inline-flex h-4 shrink-0 items-center justify-center overflow-hidden rounded p-0 transition-all duration-200 ease-out hover:text-amber-500 dark:hover:text-amber-300 ${
                          favoriteTagIds.has(Number(t.id)) || t.is_favorite
                            ? 'pointer-events-auto ml-0.5 w-4 text-amber-500 opacity-100 dark:text-amber-400'
                            : 'pointer-events-none ml-0 w-0 text-zinc-400 opacity-0 group-hover/tag:pointer-events-auto group-hover/tag:ml-0.5 group-hover/tag:w-4 group-hover/tag:opacity-100 focus-visible:pointer-events-auto focus-visible:ml-0.5 focus-visible:w-4 focus-visible:opacity-100 dark:text-ui-faint'
                        }`}
                      >
                        <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center">
                          {favoriteTagIds.has(Number(t.id)) || t.is_favorite ? (
                            <StarRoundedIcon sx={{ fontSize: 13 }} />
                          ) : (
                            <StarBorderRoundedIcon sx={{ fontSize: 13 }} />
                          )}
                        </span>
                      </button>
                    )}
                  </span>
                  {count !== null && <span className="skeuo-tag-count shrink-0">{count}</span>}
                </div>
              </Tooltip>
              {editMode && (
                <span className="inline-flex shrink-0 items-center pr-0 transition-all duration-200 ease-out group-hover/tag:pr-1">
                  {canRename && onSetTagColor && (
                    <button
                      type="button"
                      aria-label={zh(`设置颜色：${t.name}`, `Set colour: ${t.name}`)}
                      title={zh('设置标签颜色', 'Set tag colour')}
                      data-testid={`tag-color-btn-${t.id}`}
                      className="inline-flex h-5 shrink-0 items-center justify-center overflow-hidden rounded bg-slate-100/90 p-0 text-slate-600 opacity-0 transition-all duration-200 ease-out hover:bg-slate-200 dark:bg-zinc-700/90 dark:text-zinc-200 dark:hover:bg-zinc-600 pointer-events-none ml-0 w-0 group-hover/tag:pointer-events-auto group-hover/tag:ml-1 group-hover/tag:w-5 group-hover/tag:opacity-100 focus-visible:pointer-events-auto focus-visible:ml-1 focus-visible:w-5 focus-visible:opacity-100"
                      onMouseDown={(event) => {
                        event.preventDefault()
                        event.stopPropagation()
                      }}
                      onClick={(event) => {
                        event.preventDefault()
                        event.stopPropagation()
                        setColorTag(t)
                        setColorBatchIds(null)
                        setColorValue(String(t?.color || '').trim())
                        setColorError('')
                      }}
                    >
                      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center">
                        <PaletteOutlinedIcon sx={{ fontSize: 13 }} />
                      </span>
                    </button>
                  )}
                  {canRename && (
                    <button
                      type="button"
                      aria-label={zh(`管理别名：${t.name}`, `Manage aliases: ${t.name}`)}
                      title={zh('别名（同一标签的其他写法）', 'Aliases for this tag')}
                      data-testid={`tag-alias-btn-${t.id}`}
                      className="inline-flex h-5 shrink-0 items-center justify-center overflow-hidden rounded bg-slate-100/90 p-0 text-slate-600 opacity-0 transition-all duration-200 ease-out hover:bg-slate-200 dark:bg-zinc-700/90 dark:text-zinc-200 dark:hover:bg-zinc-600 pointer-events-none ml-0 w-0 group-hover/tag:pointer-events-auto group-hover/tag:ml-1 group-hover/tag:w-5 group-hover/tag:opacity-100 focus-visible:pointer-events-auto focus-visible:ml-1 focus-visible:w-5 focus-visible:opacity-100"
                      onMouseDown={(event) => {
                        event.preventDefault()
                        event.stopPropagation()
                      }}
                      onClick={(event) => {
                        event.preventDefault()
                        event.stopPropagation()
                        openAliasDialog(t)
                      }}
                    >
                      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center">
                        <LabelOutlinedIcon sx={{ fontSize: 13 }} />
                      </span>
                    </button>
                  )}
                  {showDelete && (
                    <button
                      type="button"
                      aria-label={zh('删除标签', 'Delete tag')}
                      title={zh('删除标签', 'Delete tag')}
                      data-testid={`tag-delete-btn-${t.id}`}
                      disabled={deletingId === t.id}
                      className="inline-flex h-5 shrink-0 items-center justify-center overflow-hidden rounded bg-rose-50/90 p-0 text-rose-600 opacity-0 transition-all duration-200 ease-out hover:bg-rose-100 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/50 pointer-events-none ml-0 w-0 group-hover/tag:pointer-events-auto group-hover/tag:ml-1 group-hover/tag:w-5 group-hover/tag:opacity-100 focus-visible:pointer-events-auto focus-visible:ml-1 focus-visible:w-5 focus-visible:opacity-100 disabled:opacity-40"
                      onMouseDown={(event) => {
                        event.preventDefault()
                        event.stopPropagation()
                      }}
                      onClick={async (event) => {
                        event.preventDefault()
                        event.stopPropagation()
                        if (deletingId === t.id) return
                        if (
                          !window.confirm(zh(`确定删除标签“${t.name}”吗？`, `Delete tag "${t.name}"?`))
                        )
                          return
                        setDeletingId(t.id)
                        setBatchError('')
                        try {
                          await onDeleteTag?.(t)
                        } catch (err) {
                          setBatchError(getErrorMessage(err))
                        } finally {
                          setDeletingId(null)
                        }
                      }}
                    >
                      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center">
                        <CloseOutlinedIcon sx={{ fontSize: 13 }} />
                      </span>
                    </button>
                  )}
                </span>
              )}
            </div>
          )
        })}
      </div>
    )
  }

  if (!open) return null
  return (
    <AppModal
      ariaLabel={zh('标签管理', 'Tag Management')}
      contentClassName="mx-4 flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-white dark:bg-ui-surface shadow-2xl ring-1 ring-slate-200/70 dark:ring-ui-border/70"
      onClose={onClose}
    >
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200/70 bg-slate-50/80 px-6 py-4 dark:border-ui-border/70 dark:bg-ui-canvas/80">
        <h2 className="shrink-0 text-lg font-semibold text-slate-900 dark:text-ui-text">
          {zh('标签管理', 'Tag Management')}
        </h2>
        <div className="mx-4 flex min-w-0 flex-1 items-center">
          <TextField
            size="small"
            fullWidth
            value={tagQuery}
            onChange={(event) => setTagQuery(event.target.value)}
            placeholder={zh('搜索标签', 'Search tags')}
            aria-label={zh('搜索标签', 'Search tags')}
            sx={{ maxWidth: 320 }}
            InputProps={{
              endAdornment: tagQuery ? (
                <InputAdornment position="end">
                  <IconButton
                    size="small"
                    edge="end"
                    onClick={() => setTagQuery('')}
                    aria-label={zh('清除搜索内容', 'Clear search')}
                    title={zh('清除搜索内容', 'Clear search')}
                  >
                    <CloseOutlinedIcon fontSize="small" />
                  </IconButton>
                </InputAdornment>
              ) : null,
            }}
          />
        </div>
        <IconButton
          type="button"
          size="small"
          onClick={onClose}
          aria-label={zh('关闭标签管理', 'Close tag management')}
          title={zh('关闭', 'Close')}
        >
          <CloseOutlinedIcon fontSize="small" />
        </IconButton>
      </div>
      <div className="tag-management-modal-list min-h-0 flex-1 overflow-y-auto px-6 py-5">
        {tagLegend.length > 0 && (
          <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-ui-faint">
            {tagLegend.map((item) => (
              <span key={item.label} className="inline-flex items-center gap-1.5">
                <span className={`h-2.5 w-2.5 rounded-full border ${item.className || ''}`} />
                {item.label}
              </span>
            ))}
          </div>
        )}
        {categoryGroups.length > 0 ? (
          <div className="space-y-6">
            {categoryGroups.map((group) => (
              <div
                key={group.category || DEFAULT_CATEGORY_VALUE}
                className={`space-y-2 rounded-xl transition ${
                  dropCategoryName === group.category
                    ? 'bg-slate-50 ring-2 ring-slate-300 dark:bg-ui-hover dark:ring-ui-border'
                    : ''
                }`}
                onDragOver={(event) => {
                  if (dragTagIds.length === 0) return
                  event.preventDefault()
                  event.dataTransfer.dropEffect = 'move'
                  if (dropCategoryName !== group.category) setDropCategoryName(group.category)
                }}
                onDragLeave={() => {
                  setDropCategoryName((prev) => (prev === group.category ? null : prev))
                }}
                onDrop={(event) => {
                  event.preventDefault()
                  handleDropOnCategory(group.category)
                }}
              >
                <div className="flex items-center gap-1.5 text-base font-semibold text-slate-800 dark:text-ui-text">
                  <span>
                    {group.category
                      ? zh(group.category, categoryEnglishLabels[group.category] || group.category)
                      : zh('默认分类', 'Default')}
                  </span>
                  {onSetCategoryLocked
                    ? (() => {
                        const matched = categoriesWithDefault.find(
                          (item) =>
                            (item?.is_default ? '' : String(item?.name || '').trim()) === group.category
                        )
                        if (!matched) return null
                        const busy = categoryBusyId === matched.id
                        return (
                          <IconButton
                            size="small"
                            disabled={busy}
                            aria-label={
                              matched.locked
                                ? zh(`解锁分类：${matched.name}`, `Unlock category: ${matched.name}`)
                                : zh(`锁定分类：${matched.name}`, `Lock category: ${matched.name}`)
                            }
                            title={
                              matched.locked
                                ? zh('已锁定：自动整理不会改这里的标签', 'Locked: auto organize leaves these tags alone')
                                : zh('锁定后自动整理不会改这里的标签', 'Lock: auto organize leaves these tags alone')
                            }
                            onClick={async () => {
                              setCategoryBusyId(matched.id)
                              try {
                                await onSetCategoryLocked(matched.id, !matched.locked)
                              } finally {
                                setCategoryBusyId(null)
                              }
                            }}
                          >
                            {matched.locked ? (
                              <LockOutlinedIcon fontSize="small" />
                            ) : (
                              <LockOpenOutlinedIcon fontSize="small" />
                            )}
                          </IconButton>
                        )
                      })()
                    : null}
                </div>
                {renderTagGroup(group.tags)}
              </div>
            ))}
          </div>
        ) : (
          <div className="text-sm text-slate-400 dark:text-ui-faint">
            {zh('暂无标签', 'No tags')}
          </div>
        )}
      </div>
      <div className="shrink-0 border-t border-slate-200/70 bg-slate-50/80 px-6 py-4 dark:border-ui-border/70 dark:bg-ui-canvas/80">
        {(actionMessage || batchError) && (
          <div className="mb-3 space-y-1">
            {actionMessage && (
              <div className="text-sm text-emerald-700 dark:text-emerald-300">{actionMessage}</div>
            )}
            {batchError && (
              <div className="text-sm text-rose-600 dark:text-rose-300">{batchError}</div>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {!multiSelect && !editMode && onOrganizeTags && (
            <Button
              size="small"
              variant="outlined"
              onClick={handleOrganizeTags}
              startIcon={<AutoFixHighOutlinedIcon />}
              disabled={organizing}
              title={organizeButtonTitle}
              sx={footerButtonSx}
            >
              {organizing ? organizingButtonLabel : organizeButtonLabel}
            </Button>
          )}
          {!editMode && !multiSelect && (
            <Button
              size="small"
              variant="outlined"
              onClick={() => {
                setCategoryError('')
                setCategoryManageOpen(true)
              }}
              startIcon={<FolderOutlinedIcon />}
              sx={footerButtonSx}
            >
              {zh('分类管理', 'Manage categories')}
            </Button>
          )}
          {!multiSelect && (
            <Button
              size="small"
              variant={editMode ? 'text' : 'contained'}
              disableElevation
              startIcon={editMode ? <ArrowBackOutlinedIcon /> : <EditOutlinedIcon />}
              onClick={handleToggleEditMode}
              sx={editMode ? exitButtonSx : editButtonSx}
            >
              {editMode ? zh('退出编辑', 'Exit edit') : zh('编辑', 'Edit')}
            </Button>
          )}
          {!multiSelect && (
            <Button
              size="small"
              variant="contained"
              color="success"
              disableElevation
              startIcon={<AddOutlinedIcon />}
              onClick={() => {
                setCreateError('')
                setNewTagName('')
                setNewTagCategoryValue(DEFAULT_CATEGORY_VALUE)
                setCreateOpen(true)
              }}
              sx={compactButtonSx}
            >
              {zh('新增标签', 'New tag')}
            </Button>
          )}
          {!multiSelect && onListSnapshots && (
            <Button
              size="small"
              variant="outlined"
              startIcon={<SaveOutlinedIcon />}
              onClick={openSnapshots}
              sx={footerButtonSx}
            >
              {zh('标签快照', 'Tag snapshots')}
            </Button>
          )}
          {editMode && !multiSelect && onListMergeLogs && (
            <Button
              size="small"
              variant="outlined"
              startIcon={<HistoryOutlinedIcon />}
              onClick={openMergeLogs}
              sx={footerButtonSx}
            >
              {zh('合并记录', 'Merge history')}
            </Button>
          )}
          {/* 编辑态已经自带勾选与批量按钮，不再需要「多选调整分类」这一跳。 */}
          {!editMode && (
            <Button
              size="small"
              variant={multiSelect ? 'text' : 'outlined'}
              startIcon={multiSelect ? <ArrowBackOutlinedIcon /> : <ChecklistOutlinedIcon />}
              disabled={batchDeleting}
              onClick={() => {
                setMultiSelect((prev) => !prev)
                setSelectedTagIds([])
                setBatchCategoryValue('')
                setBatchError('')
                setHoverTagId(null)
              }}
              sx={multiSelect ? exitButtonSx : compactButtonSx}
            >
              {multiSelect ? zh('退出多选', 'Exit multi-select') : zh('多选', 'Multi-select')}
            </Button>
          )}
          {multiSelect && (
            <span
              role="status"
              className="text-xs tabular-nums text-slate-600 dark:text-ui-secondary"
            >
              {zh(`已选 ${selectedIds.length} 个标签`, `${selectedIds.length} selected`)}
            </span>
          )}
          {(multiSelect || editMode) &&
            (editMode ? (
              <>
              <Button
                size="small"
                variant="contained"
                disableElevation
                startIcon={<DriveFileMoveOutlinedIcon />}
                onClick={() => {
                  setBatchCategoryValue('')
                  setBatchNewCategoryName('')
                  setBatchError('')
                  setBatchCategoryOpen(true)
                }}
                disabled={selectedIds.length === 0}
                sx={compactButtonSx}
              >
                {zh('调整分类', 'Move tags')}
              </Button>
              {/* 归一：选中的多个标签合成一个，其余写法变成别名 */}
              <Button
                size="small"
                variant="contained"
                disableElevation
                startIcon={<MergeTypeOutlinedIcon />}
                onClick={() => {
                  if (selectedIds.length < 2) return
                  setMergeTargetId(selectedIds[0] || null)
                  setMergeError('')
                  setMergeOpen(true)
                }}
                disabled={selectedIds.length < 2}
                sx={compactButtonSx}
              >
                {zh('合并标签', 'Merge tags')}
              </Button>
              {selectedIds.length > 0 && onSetTagColors && (
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<PaletteOutlinedIcon />}
                  onClick={() => {
                    setColorBatchIds(selectedIds)
                    setColorTag(null)
                    setColorValue('')
                    setColorError('')
                  }}
                  sx={footerButtonSx}
                >
                  {zh('设置颜色', 'Set colour')}
                </Button>
              )}
                <Button
                  size="small"
                  variant="outlined"
                  color="error"
                  startIcon={<DeleteOutlineIcon />}
                  disabled={selectedIds.length === 0 || batchDeleting}
                  onClick={() => setBatchDeleteOpen(true)}
                  sx={footerButtonSx}
                >
                  {batchDeleting ? zh('删除中…', 'Deleting...') : zh('批量删除', 'Delete selected')}
                </Button>
              </>
            ) : (
              <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
                <Button
                  size="small"
                  variant="contained"
                  disableElevation
                  startIcon={<SearchOutlinedIcon />}
                  onClick={() => {
                    if (selectedIds.length === 0) return
                    onApplyTagFilter(selectedIds)
                    onClose()
                  }}
                  disabled={batchDeleting || selectedIds.length === 0}
                  sx={compactButtonSx}
                >
                  {zh('查找视频', 'Find videos')}
                </Button>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<DriveFileMoveOutlinedIcon />}
                  onClick={() => {
                    setBatchCategoryValue('')
                    setBatchNewCategoryName('')
                    setBatchError('')
                    setBatchCategoryOpen(true)
                  }}
                  disabled={batchDeleting || selectedIds.length === 0}
                  sx={footerButtonSx}
                >
                  {zh('调整分类', 'Move tags')}
                </Button>
                <Button
                  size="small"
                  variant="outlined"
                  color="error"
                  startIcon={<DeleteOutlineIcon />}
                  onClick={() => setBatchDeleteOpen(true)}
                  disabled={batchDeleting || selectedIds.length === 0}
                  sx={compactButtonSx}
                >
                  {batchDeleting ? zh('删除中…', 'Deleting...') : zh('批量删除', 'Delete selected')}
                </Button>
              </div>
            ))}
        </div>
      </div>
      {batchDeleteOpen && (
        <AppModal
          ariaLabel={zh('批量删除标签', 'Delete selected tags')}
          className="px-4"
          closeDisabled={batchDeleting}
          contentClassName="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl dark:bg-ui-surface"
          onClose={() => setBatchDeleteOpen(false)}
          zIndex={1400}
        >
          <p className="text-base font-semibold text-slate-900 dark:text-ui-text">
            {zh(
              `确定删除选中的 ${selectedIds.length} 个标签吗？`,
              `Delete the ${selectedIds.length} selected tags?`
            )}
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button
              size="small"
              variant="outlined"
              onClick={() => setBatchDeleteOpen(false)}
              sx={footerButtonSx}
            >
              {zh('取消', 'Cancel')}
            </Button>
            <Button
              size="small"
              variant="contained"
              color="error"
              disableElevation
              disabled={!selectedIds.length || batchDeleting}
              onClick={handleBatchDelete}
              sx={compactButtonSx}
            >
              {zh('确认删除', 'Confirm deletion')}
            </Button>
          </div>
        </AppModal>
      )}
      {batchCategoryOpen && (
        <AppModal
          ariaLabel={zh('调整标签分类', 'Move tags to category')}
          className="px-4"
          closeDisabled={assigningCategory}
          contentClassName="w-full max-w-sm rounded-2xl bg-white dark:bg-ui-surface p-5 shadow-xl"
          onClose={() => {
            setBatchCategoryOpen(false)
            setBatchError('')
          }}
          zIndex={1400}
        >
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-ui-text">
                {zh('调整标签分类', 'Move tags to category')}
              </h3>
              <div className="mt-1 text-xs text-slate-400 dark:text-ui-faint">
                {zh(`已选择 ${selectedIds.length} 个标签`, `${selectedIds.length} tags selected`)}
              </div>
            </div>
            <IconButton
              size="small"
              disabled={assigningCategory}
              onClick={() => {
                setBatchCategoryOpen(false)
                setBatchError('')
              }}
              aria-label={zh('关闭调整分类', 'Close category assignment')}
            >
              <CloseOutlinedIcon fontSize="small" />
            </IconButton>
          </div>
          <div
            role="radiogroup"
            aria-label={zh('目标分类', 'Target category')}
            className="max-h-[48vh] space-y-2 overflow-y-auto pr-1"
          >
            {categoriesWithDefault.map((category) => {
              const value = category.is_default ? DEFAULT_CATEGORY_VALUE : String(category.id)
              const selected = batchCategoryValue === value
              return (
                <label
                  key={category.id}
                  className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-sm transition ${
                    selected
                      ? 'border-slate-700 bg-slate-50 text-slate-900 dark:border-ui-border dark:bg-ui-canvas dark:text-ui-text'
                      : 'border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50 dark:border-ui-border dark:text-ui-secondary dark:hover:border-ui-faint dark:hover:bg-ui-hover'
                  }`}
                >
                  <input
                    type="radio"
                    name="batch-tag-category"
                    value={value}
                    checked={selected}
                    onChange={(event) => setBatchCategoryValue(event.target.value)}
                    className="h-4 w-4 border-slate-300 text-slate-900 focus:ring-slate-400 dark:border-ui-border dark:text-ui-text dark:focus:ring-ui-border"
                  />
                  <span className="truncate">{categoryDisplayName(category)}</span>
                </label>
              )
            })}
          </div>
          {batchError && (
            <div className="mt-2 text-sm text-rose-600 dark:text-rose-300">{batchError}</div>
          )}
          <div className="mt-5 flex items-center justify-between gap-2">
            <Button
              size="small"
              variant="outlined"
              disabled={assigningCategory}
              onClick={() => {
                setBatchNewCategoryName('')
                setBatchCreateCategoryError('')
                setBatchCreateCategoryOpen(true)
              }}
              sx={compactButtonSx}
            >
              {zh('新建分类', 'New category')}
            </Button>
            <div className="flex gap-2">
              <Button
                size="small"
                variant="outlined"
                disabled={assigningCategory}
                onClick={() => {
                  setBatchCategoryOpen(false)
                  setBatchError('')
                }}
                sx={compactButtonSx}
              >
                {zh('取消', 'Cancel')}
              </Button>
              <Button
                size="small"
                variant="contained"
                disabled={assigningCategory || !batchCategoryValue}
                onClick={handleAssignCategory}
                sx={compactButtonSx}
              >
                {assigningCategory ? zh('调整中…', 'Updating...') : zh('确认调整', 'Confirm')}
              </Button>
            </div>
          </div>
        </AppModal>
      )}
      {batchCreateCategoryOpen && (
        <AppModal
          ariaLabel={zh('新建分类', 'New category')}
          className="px-4"
          closeDisabled={batchCreatingCategory}
          contentClassName="w-full max-w-sm rounded-2xl bg-white dark:bg-ui-surface p-5 shadow-xl"
          onClose={() => setBatchCreateCategoryOpen(false)}
          zIndex={1500}
        >
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900 dark:text-ui-text">
              {zh('新建分类', 'New category')}
            </h3>
            <IconButton
              size="small"
              disabled={batchCreatingCategory}
              onClick={() => setBatchCreateCategoryOpen(false)}
              aria-label={zh('关闭新建分类', 'Close new category')}
            >
              <CloseOutlinedIcon fontSize="small" />
            </IconButton>
          </div>
          <TextField
            fullWidth
            size="small"
            value={batchNewCategoryName}
            onChange={(event) => setBatchNewCategoryName(event.target.value)}
            placeholder={zh('请输入分类名称', 'Enter category name')}
          />
          {batchCreateCategoryError && (
            <div className="mt-2 text-sm text-rose-600 dark:text-rose-300">
              {batchCreateCategoryError}
            </div>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <Button
              size="small"
              variant="outlined"
              disabled={batchCreatingCategory}
              onClick={() => setBatchCreateCategoryOpen(false)}
              sx={compactButtonSx}
            >
              {zh('取消', 'Cancel')}
            </Button>
            <Button
              size="small"
              variant="contained"
              disabled={batchCreatingCategory || !batchNewCategoryName.trim()}
              onClick={async () => {
                const name = batchNewCategoryName.trim()
                if (!name) return
                setBatchCreatingCategory(true)
                setBatchCreateCategoryError('')
                try {
                  const created = await onCreateCategory?.(name)
                  const categoryId = Number(created?.id)
                  if (!Number.isFinite(categoryId) || categoryId <= 0) {
                    throw new Error(zh('新建分类失败', 'Failed to create category'))
                  }
                  setBatchCategoryValue(String(categoryId))
                  setBatchCreateCategoryOpen(false)
                  setBatchNewCategoryName('')
                } catch (err) {
                  setBatchCreateCategoryError(getErrorMessage(err))
                } finally {
                  setBatchCreatingCategory(false)
                }
              }}
              sx={compactButtonSx}
            >
              {batchCreatingCategory ? zh('创建中…', 'Creating...') : zh('创建', 'Create')}
            </Button>
          </div>
        </AppModal>
      )}
      {categoryManageOpen && (
        <AppModal
          ariaLabel={zh('分类管理', 'Category management')}
          className="px-4"
          closeDisabled={categoryBusyId !== null}
          contentClassName="flex max-h-[75vh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white dark:bg-ui-surface shadow-xl"
          onClose={() => setCategoryManageOpen(false)}
          zIndex={1400}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-ui-border">
            <h3 className="text-base font-semibold text-slate-900 dark:text-ui-text">
              {zh('分类管理', 'Category management')}
            </h3>
            <IconButton
              size="small"
              disabled={categoryBusyId !== null}
              onClick={() => setCategoryManageOpen(false)}
              aria-label={zh('关闭分类管理', 'Close category management')}
            >
              <CloseOutlinedIcon fontSize="small" />
            </IconButton>
          </div>
          <div className="shrink-0 border-b border-slate-100 p-4 dark:border-ui-border">
            <div className="flex gap-2">
              <TextField
                size="small"
                fullWidth
                value={newCategoryName}
                onChange={(event) => setNewCategoryName(event.target.value)}
                placeholder={zh('新分类名称', 'New category name')}
              />
              <Button
                size="small"
                variant="contained"
                disabled={categoryBusyId !== null || !newCategoryName.trim()}
                onClick={async () => {
                  const name = newCategoryName.trim()
                  if (!name) return
                  setCategoryBusyId('__new')
                  setCategoryError('')
                  try {
                    await onCreateCategory?.(name)
                    setNewCategoryName('')
                  } catch (err) {
                    setCategoryError(getErrorMessage(err))
                  } finally {
                    setCategoryBusyId(null)
                  }
                }}
                sx={compactButtonSx}
              >
                {zh('新增', 'Add')}
              </Button>
            </div>
            {categoryError && (
              <div className="mt-2 text-sm text-rose-600 dark:text-rose-300">{categoryError}</div>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {localCategories.length > 0 ? (
              <SortableList
                items={localCategories}
                onReorder={setLocalCategories}
                onReorderCommit={handleCategoryReorderCommit}
                getLabel={categoryDisplayName}
                getMeta={(category) =>
                  categoryEditingId === category.id
                    ? null
                    : zh(
                        `${categoryUsageCounts.get(category.id) || 0} 个标签`,
                        `${categoryUsageCounts.get(category.id) || 0} tags`
                      )
                }
                renderLabel={(category) =>
                  categoryEditingId === category.id ? (
                    <TextField
                      size="small"
                      fullWidth
                      value={categoryEditingName}
                      onChange={(event) => setCategoryEditingName(event.target.value)}
                    />
                  ) : (
                    <div className="truncate text-sm font-medium text-slate-700 dark:text-ui-secondary">
                      {categoryDisplayName(category)}
                    </div>
                  )
                }
                renderActions={(category) => {
                  const editing = categoryEditingId === category.id
                  const busy = categoryBusyId === category.id
                  const lockButton = onSetCategoryLocked ? (
                    <IconButton
                      size="small"
                      aria-label={
                        category.locked
                          ? zh(`解锁分类：${category.name}`, `Unlock category: ${category.name}`)
                          : zh(`锁定分类：${category.name}`, `Lock category: ${category.name}`)
                      }
                      title={
                        category.locked
                          ? zh('已锁定：自动整理不会改这里的标签', 'Locked: auto organize leaves these tags alone')
                          : zh('锁定后自动整理不会改这里的标签', 'Lock: auto organize leaves these tags alone')
                      }
                      disabled={busy}
                      onClick={async () => {
                        setCategoryError('')
                        try {
                          await onSetCategoryLocked(category.id, !category.locked)
                        } catch (err) {
                          setCategoryError(getErrorMessage(err))
                        }
                      }}
                    >
                      {category.locked ? (
                        <LockOutlinedIcon fontSize="small" />
                      ) : (
                        <LockOpenOutlinedIcon fontSize="small" />
                      )}
                    </IconButton>
                  ) : null
                  if (category.is_default) return lockButton
                  return editing ? (
                    <>
                      <Button
                        size="small"
                        variant="contained"
                        disabled={busy || !categoryEditingName.trim()}
                        onClick={async () => {
                          const name = categoryEditingName.trim()
                          if (!name) return
                          setCategoryBusyId(category.id)
                          setCategoryError('')
                          try {
                            await onRenameCategory?.(category.id, name)
                            setCategoryEditingId(null)
                            setCategoryEditingName('')
                          } catch (err) {
                            setCategoryError(getErrorMessage(err))
                          } finally {
                            setCategoryBusyId(null)
                          }
                        }}
                        sx={compactButtonSx}
                      >
                        {zh('保存', 'Save')}
                      </Button>
                      <Button
                        size="small"
                        disabled={busy}
                        onClick={() => {
                          setCategoryEditingId(null)
                          setCategoryEditingName('')
                        }}
                        sx={compactButtonSx}
                      >
                        {zh('取消', 'Cancel')}
                      </Button>
                    </>
                  ) : (
                    <>
                      {lockButton}
                      <IconButton
                        size="small"
                        disabled={categoryBusyId !== null}
                        onClick={() => {
                          setCategoryEditingId(category.id)
                          setCategoryEditingName(category.name || '')
                          setCategoryError('')
                        }}
                        aria-label={zh('修改分类', 'Rename category')}
                      >
                        <EditOutlinedIcon fontSize="small" />
                      </IconButton>
                      <IconButton
                        size="small"
                        disabled={categoryBusyId !== null}
                        onClick={async () => {
                          if (
                            !window.confirm(
                              zh(
                                `确定删除分类“${category.name}”吗？该分类中的标签将移至默认分类。`,
                                `Delete category "${category.name}"? Its tags will move to the default category.`
                              )
                            )
                          )
                            return
                          setCategoryBusyId(category.id)
                          setCategoryError('')
                          try {
                            await onDeleteCategory?.(category.id)
                          } catch (err) {
                            setCategoryError(getErrorMessage(err))
                          } finally {
                            setCategoryBusyId(null)
                          }
                        }}
                        aria-label={zh('删除分类', 'Delete category')}
                      >
                        <CloseOutlinedIcon fontSize="small" />
                      </IconButton>
                    </>
                  )
                }}
                disabled={categoryBusyId !== null || categoryEditingId !== null}
              />
            ) : (
              <div className="py-6 text-center text-sm text-slate-400 dark:text-ui-faint">
                {zh('暂无分类', 'No categories')}
              </div>
            )}
          </div>
        </AppModal>
      )}
      {createOpen && (
        <AppModal
          ariaLabel={zh('新增标签', 'New tag')}
          className="px-4"
          closeDisabled={creating}
          contentClassName="w-full max-w-sm rounded-2xl bg-white dark:bg-ui-surface p-5 shadow-xl"
          onClose={() => setCreateOpen(false)}
          zIndex={1400}
        >
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900 dark:text-ui-text">
              {zh('新增标签', 'New tag')}
            </h3>
            <IconButton
              size="small"
              onClick={() => setCreateOpen(false)}
              aria-label={zh('关闭新增标签', 'Close new tag')}
            >
              <CloseOutlinedIcon fontSize="small" />
            </IconButton>
          </div>
          <div className="space-y-3">
            <TextField
              size="small"
              fullWidth
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
              placeholder={zh('请输入标签名', 'Enter tag name')}
            />
            <TextField
              select
              size="small"
              fullWidth
              label={zh('分类', 'Category')}
              value={newTagCategoryValue}
              onChange={(event) => setNewTagCategoryValue(event.target.value)}
              SelectProps={{
                MenuProps: {
                  sx: { zIndex: 1500 },
                },
              }}
            >
              {categoriesWithDefault.map((category) => (
                <MenuItem
                  key={category.id}
                  value={category.is_default ? DEFAULT_CATEGORY_VALUE : String(category.id)}
                >
                  {categoryDisplayName(category)}
                </MenuItem>
              ))}
            </TextField>
            {createError && (
              <div className="text-sm text-red-600 dark:text-red-300">{createError}</div>
            )}
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button
              size="small"
              variant="outlined"
              onClick={() => setCreateOpen(false)}
              sx={compactButtonSx}
            >
              {zh('取消', 'Cancel')}
            </Button>
            <Button
              size="small"
              variant="contained"
              onClick={async () => {
                const trimmed = newTagName.trim()
                if (!trimmed) {
                  setCreateError(zh('标签名不能为空', 'Tag name cannot be empty'))
                  return
                }
                setCreating(true)
                setCreateError('')
                try {
                  const categoryId =
                    newTagCategoryValue === DEFAULT_CATEGORY_VALUE
                      ? null
                      : Number(newTagCategoryValue)
                  await onCreateTag?.(trimmed, categoryId)
                  setCreateOpen(false)
                  setNewTagName('')
                  setNewTagCategoryValue(DEFAULT_CATEGORY_VALUE)
                } catch (err) {
                  setCreateError(getErrorMessage(err))
                } finally {
                  setCreating(false)
                }
              }}
              disabled={creating || !newTagCategoryValue}
              sx={compactButtonSx}
            >
              {creating ? zh('创建中…', 'Creating...') : zh('创建', 'Create')}
            </Button>
          </div>
        </AppModal>
      )}
      {renameOpen && (
        <AppModal
          ariaLabel={zh('重命名标签', 'Rename tag')}
          className="px-4"
          closeDisabled={renaming}
          contentClassName="w-full max-w-sm rounded-2xl bg-white dark:bg-ui-surface p-5 shadow-xl"
          onClose={handleCloseRename}
          zIndex={1400}
        >
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900 dark:text-ui-text">
              {zh('重命名标签', 'Rename tag')}
            </h3>
            <IconButton
              size="small"
              onClick={handleCloseRename}
              aria-label={zh('关闭重命名', 'Close rename')}
            >
              <CloseOutlinedIcon fontSize="small" />
            </IconButton>
          </div>
          <div className="space-y-3">
            <TextField
              size="small"
              fullWidth
              value={renameTagName}
              onChange={(e) => setRenameTagName(e.target.value)}
              placeholder={zh('请输入新的标签名', 'Enter a new tag name')}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  handleCloseRename()
                }
              }}
            />
            {renameError && (
              <div className="text-sm text-red-600 dark:text-red-300">{renameError}</div>
            )}
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button
              size="small"
              variant="outlined"
              onClick={handleCloseRename}
              sx={compactButtonSx}
            >
              {zh('取消', 'Cancel')}
            </Button>
            <Button
              size="small"
              variant="contained"
              onClick={async () => {
                const trimmed = renameTagName.trim()
                if (!trimmed) {
                  setRenameError(zh('标签名不能为空', 'Tag name cannot be empty'))
                  return
                }
                if (!renameTagId) {
                  setRenameError(zh('标签不存在', 'Tag not found'))
                  return
                }
                if (trimmed === renameOriginalName) {
                  handleCloseRename()
                  return
                }
                setRenaming(true)
                setRenameError('')
                try {
                  await onRenameTag?.(renameTagId, trimmed)
                  handleCloseRename()
                } catch (err) {
                  setRenameError(getErrorMessage(err))
                } finally {
                  setRenaming(false)
                }
              }}
              disabled={renaming}
              sx={compactButtonSx}
            >
              {renaming ? zh('保存中…', 'Saving...') : zh('保存', 'Save')}
            </Button>
          </div>
        </AppModal>
      )}
      {snapshotsOpen && (
        <AppModal
          ariaLabel={zh('标签快照', 'Tag snapshots')}
          className="px-4"
          closeDisabled={snapshotActionId !== null}
          contentClassName="w-full max-w-md rounded-2xl bg-white dark:bg-ui-surface p-5 shadow-xl"
          onClose={() => setSnapshotsOpen(false)}
          zIndex={1400}
        >
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-ui-text">
                {zh('标签快照', 'Tag snapshots')}
              </h3>
              <div className="mt-1 text-xs text-slate-400 dark:text-ui-faint">
                {zh(
                  '保存整套标签（分类、颜色、别名、作品关联），整理不满意时一键恢复',
                  'Save the whole tag library and roll back a bad organize run'
                )}
              </div>
            </div>
            <IconButton
              size="small"
              disabled={snapshotActionId !== null}
              onClick={() => setSnapshotsOpen(false)}
              aria-label={zh('关闭快照', 'Close snapshots')}
            >
              <CloseOutlinedIcon fontSize="small" />
            </IconButton>
          </div>
          <div className="flex gap-2">
            <TextField
              size="small"
              fullWidth
              value={snapshotName}
              onChange={(event) => setSnapshotName(event.target.value)}
              placeholder={zh('快照名称（可留空自动命名）', 'Snapshot name (optional)')}
            />
            <Button
              size="small"
              variant="contained"
              disableElevation
              disabled={snapshotsBusy}
              onClick={async () => {
                setSnapshotsBusy(true)
                setSnapshotError('')
                try {
                  await onCreateSnapshot?.(snapshotName)
                  setSnapshotName('')
                  const rows = await onListSnapshots?.()
                  setSnapshots(Array.isArray(rows) ? rows : [])
                } catch (err) {
                  setSnapshotError(getErrorMessage(err))
                } finally {
                  setSnapshotsBusy(false)
                }
              }}
              sx={compactButtonSx}
            >
              {zh('保存快照', 'Save')}
            </Button>
          </div>
          <div className="mt-3 max-h-[45vh] space-y-2 overflow-y-auto">
            {snapshotsBusy && snapshots.length === 0 ? (
              <div className="text-xs text-slate-400 dark:text-ui-faint">{zh('加载中…', 'Loading...')}</div>
            ) : snapshots.length === 0 ? (
              <div className="text-xs text-slate-400 dark:text-ui-faint">
                {zh('还没有快照', 'No snapshots yet')}
              </div>
            ) : (
              snapshots.map((snap) => (
                <div
                  key={snap.id}
                  className="rounded-lg border border-slate-200 px-3 py-2 dark:border-ui-border"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm text-slate-700 dark:text-ui-secondary">
                        {snap.name}
                      </div>
                      <div className="text-xs text-slate-400 dark:text-ui-faint">
                        {String(snap.created_at || '').replace('T', ' ').slice(0, 19)} ·{' '}
                        {zh(`${snap.tag_count} 个标签`, `${snap.tag_count} tags`)}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        size="small"
                        variant="outlined"
                        disabled={snapshotActionId !== null}
                        color={confirmRestoreId === snap.id ? 'error' : 'primary'}
                        onClick={async () => {
                          if (confirmRestoreId !== snap.id) {
                            setConfirmRestoreId(snap.id)
                            window.setTimeout(() => {
                              setConfirmRestoreId((current) => (current === snap.id ? null : current))
                            }, 5000)
                            return
                          }
                          setConfirmRestoreId(null)
                          setSnapshotActionId(snap.id)
                          setSnapshotError('')
                          try {
                            await onRestoreSnapshot?.(snap.id)
                            setSnapshotsOpen(false)
                            setActionMessage(zh('已恢复标签快照', 'Snapshot restored'))
                            window.setTimeout(() => setActionMessage(''), 4000)
                          } catch (err) {
                            setSnapshotError(getErrorMessage(err))
                          } finally {
                            setSnapshotActionId(null)
                          }
                        }}
                        sx={compactButtonSx}
                      >
                        {snapshotActionId === snap.id
                          ? zh('恢复中…', 'Restoring...')
                          : confirmRestoreId === snap.id
                            ? zh('确认恢复？', 'Confirm?')
                            : zh('恢复', 'Restore')}
                      </Button>
                      <IconButton
                        size="small"
                        disabled={snapshotActionId !== null}
                        aria-label={zh('删除快照', 'Delete snapshot')}
                        onClick={async () => {
                          setSnapshotActionId(snap.id)
                          setSnapshotError('')
                          try {
                            await onDeleteSnapshot?.(snap.id)
                            setSnapshots((prev) => prev.filter((row) => row.id !== snap.id))
                          } catch (err) {
                            setSnapshotError(getErrorMessage(err))
                          } finally {
                            setSnapshotActionId(null)
                          }
                        }}
                      >
                        <DeleteOutlineIcon fontSize="inherit" />
                      </IconButton>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
          {snapshotError && (
            <div className="mt-2 text-sm text-rose-600 dark:text-rose-300">{snapshotError}</div>
          )}
        </AppModal>
      )}
      {(colorTag || (colorBatchIds && colorBatchIds.length > 0)) && (
        <AppModal
          ariaLabel={zh('标签颜色', 'Tag colour')}
          className="px-4"
          closeDisabled={colorSaving}
          contentClassName="w-full max-w-xs rounded-2xl bg-white dark:bg-ui-surface p-5 shadow-xl"
          onClose={() => {
            if (colorSaving) return
            setColorTag(null)
            setColorBatchIds(null)
            setColorError('')
          }}
          zIndex={1400}
        >
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-ui-text">
                {zh('标签颜色', 'Tag colour')}
              </h3>
              <div className="mt-1 text-xs text-slate-400 dark:text-ui-faint">
                {colorTag
                  ? colorTag.name
                  : zh(`已选择 ${colorBatchIds?.length || 0} 个标签`, `${colorBatchIds?.length || 0} tags selected`)}
              </div>
            </div>
            <IconButton
              size="small"
              disabled={colorSaving}
              onClick={() => {
                setColorTag(null)
                setColorBatchIds(null)
                setColorError('')
              }}
              aria-label={zh('关闭颜色设置', 'Close colour picker')}
            >
              <CloseOutlinedIcon fontSize="small" />
            </IconButton>
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {[
              '#22c55e', '#16a34a', '#84cc16', '#eab308', '#f97316', '#ef4444',
              '#e11d48', '#ec4899', '#d946ef', '#a855f7', '#7c3aed', '#581c87',
              '#3b82f6', '#0ea5e9', '#14b8a6', '#64748b', '#475569', '#0f172a',
            ].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setColorValue(preset)}
                aria-label={zh(`使用颜色 ${preset}`, `Use colour ${preset}`)}
                className={`h-7 w-full rounded-md border-2 transition ${
                  colorValue.toLowerCase() === preset
                    ? 'border-slate-900 dark:border-white'
                    : 'border-transparent'
                }`}
                style={{ backgroundColor: preset }}
              />
            ))}
          </div>
          <div className="mt-3 flex items-center gap-2">
            <input
              type="color"
              value={/^#[0-9a-fA-F]{6}$/.test(colorValue) ? colorValue : '#22c55e'}
              onChange={(event) => setColorValue(event.target.value)}
              aria-label={zh('自定义颜色', 'Custom colour')}
              className="h-9 w-10 shrink-0 cursor-pointer rounded border border-slate-200 bg-transparent dark:border-ui-border"
            />
            <TextField
              size="small"
              fullWidth
              value={colorValue}
              onChange={(event) => {
                const next = event.target.value.trim()
                setColorValue(next.startsWith('#') || next === '' ? next : `#${next}`)
              }}
              placeholder={zh('输入色值，如 #581c87', 'Hex, e.g. #581c87')}
              error={Boolean(colorValue) && !/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(colorValue)}
              helperText={
                Boolean(colorValue) && !/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(colorValue)
                  ? zh('颜色格式应为 #RRGGBB', 'Use #RRGGBB')
                  : ''
              }
            />
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span className="text-xs text-slate-400 dark:text-ui-faint">
              {zh('文字固定为白色', 'Text stays white')}
            </span>
            <Button
              size="small"
              variant="text"
              onClick={() => setColorValue('')}
              sx={compactButtonSx}
            >
              {zh('清除颜色', 'Clear colour')}
            </Button>
          </div>
          {colorError && (
            <div className="mt-2 text-sm text-rose-600 dark:text-rose-300">{colorError}</div>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <Button
              size="small"
              variant="outlined"
              disabled={colorSaving}
              onClick={() => {
                setColorTag(null)
                setColorError('')
              }}
              sx={compactButtonSx}
            >
              {zh('取消', 'Cancel')}
            </Button>
            <Button
              size="small"
              variant="contained"
              disableElevation
              disabled={colorSaving || (Boolean(colorValue) && !/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(colorValue))}
              onClick={async () => {
                setColorSaving(true)
                setColorError('')
                try {
                  if (!colorTag && colorBatchIds && colorBatchIds.length > 0) {
                    await onSetTagColors?.(colorBatchIds, colorValue)
                    setColorBatchIds(null)
                  } else if (colorTag) {
                    await onSetTagColor?.(colorTag.id, colorValue)
                    setColorTag(null)
                  }
                } catch (err) {
                  setColorError(getErrorMessage(err))
                } finally {
                  setColorSaving(false)
                }
              }}
              sx={compactButtonSx}
            >
              {colorSaving ? zh('保存中…', 'Saving...') : zh('保存', 'Save')}
            </Button>
          </div>
        </AppModal>
      )}
      {mergeOpen && (
        <AppModal
          ariaLabel={zh('合并标签', 'Merge tags')}
          className="px-4"
          closeDisabled={merging}
          contentClassName="w-full max-w-sm rounded-2xl bg-white dark:bg-ui-surface p-5 shadow-xl"
          onClose={() => {
            if (merging) return
            setMergeOpen(false)
            setMergeError('')
          }}
          zIndex={1400}
        >
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900 dark:text-ui-text">
              {zh('合并成一个标签', 'Merge into one tag')}
            </h3>
            <IconButton
              size="small"
              disabled={merging}
              onClick={() => {
                setMergeOpen(false)
                setMergeError('')
              }}
              aria-label={zh('关闭合并标签', 'Close merge')}
            >
              <CloseOutlinedIcon fontSize="small" />
            </IconButton>
          </div>
          <div className="mb-3 text-xs text-slate-500 dark:text-ui-faint">
            {zh(
              '选中的标签会合成一个：其余写法的作品全部归到目标标签，原名字会记成别名，以后刮削到这些写法也自动归过来。合并可以在「合并记录」里撤销。',
              'Selected tags become one: their works move to the target, the other spellings become aliases so future scrapes fold in too. Undo from Merge history.'
            )}
          </div>
          <div role="radiogroup" aria-label={zh('目标标签', 'Target tag')} className="max-h-[45vh] space-y-2 overflow-y-auto pr-1">
            {displayTags
              .filter((tag) => selectedIds.includes(tag.id))
              .map((tag) => (
                <div
                  key={tag.id}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 ${
                    mergeTargetId === tag.id
                      ? 'border-ui-primary bg-ui-primary/5'
                      : 'border-slate-200 dark:border-ui-border'
                  }`}
                >
                  <input
                    type="radio"
                    name="merge-target"
                    className="h-4 w-4"
                    checked={mergeTargetId === tag.id}
                    onChange={() => setMergeTargetId(tag.id)}
                    aria-label={tag.name}
                    disabled={merging}
                  />
                  <span className="flex-1 truncate text-sm text-slate-700 dark:text-ui-secondary">
                    {tag.name}
                  </span>
                  <span className="text-xs text-slate-400 dark:text-ui-faint">
                    {zh(`${Number(tag.count) || 0} 部`, `${Number(tag.count) || 0} works`)}
                  </span>
                </div>
              ))}
          </div>
          {mergeError && (
            <div className="mt-2 text-sm text-rose-600 dark:text-rose-300">{mergeError}</div>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <Button
              size="small"
              variant="outlined"
              disabled={merging}
              onClick={() => {
                setMergeOpen(false)
                setMergeError('')
              }}
              sx={compactButtonSx}
            >
              {zh('取消', 'Cancel')}
            </Button>
            <Button
              size="small"
              variant="contained"
              disableElevation
              disabled={merging || !mergeTargetId || selectedIds.length < 2}
              onClick={async () => {
                if (!mergeTargetId || selectedIds.length < 2) return
                const targetName =
                  displayTags.find((tag) => tag.id === mergeTargetId)?.name || ''
                setMerging(true)
                setMergeError('')
                try {
                  await onMergeTags?.(selectedIds, mergeTargetId)
                  setMergeOpen(false)
                  setSelectedTagIds([])
                  setMultiSelect(false)
                  setActionMessage(
                    zh(`已合并为「${targetName}」`, `Merged into "${targetName}"`)
                  )
                  window.setTimeout(() => setActionMessage(''), 4000)
                } catch (err) {
                  setMergeError(getErrorMessage(err))
                } finally {
                  setMerging(false)
                }
              }}
              sx={compactButtonSx}
            >
              {merging ? zh('合并中…', 'Merging...') : zh('合并', 'Merge')}
            </Button>
          </div>
        </AppModal>
      )}
      {aliasOpen && (
        <AppModal
          ariaLabel={zh('标签别名', 'Tag aliases')}
          className="px-4"
          closeDisabled={aliasBusy}
          contentClassName="w-full max-w-sm rounded-2xl bg-white dark:bg-ui-surface p-5 shadow-xl"
          onClose={() => {
            setAliasOpen(false)
            setAliasError('')
          }}
          zIndex={1400}
        >
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-ui-text">
                {zh('别名', 'Aliases')}
              </h3>
              <div className="mt-1 text-xs text-slate-400 dark:text-ui-faint">
                {zh(
                  `其他写法也归到「${aliasTag?.name || ''}」`,
                  `Other spellings of "${aliasTag?.name || ''}"`
                )}
              </div>
            </div>
            <IconButton
              size="small"
              onClick={() => {
                setAliasOpen(false)
                setAliasError('')
              }}
              aria-label={zh('关闭别名', 'Close aliases')}
            >
              <CloseOutlinedIcon fontSize="small" />
            </IconButton>
          </div>
          <div className="max-h-[35vh] space-y-1 overflow-y-auto">
            {aliasBusy ? (
              <div className="text-xs text-slate-400 dark:text-ui-faint">{zh('加载中…', 'Loading...')}</div>
            ) : aliasRows.length === 0 ? (
              <div className="text-xs text-slate-400 dark:text-ui-faint">
                {zh('还没有别名', 'No aliases yet')}
              </div>
            ) : (
              aliasRows.map((alias) => (
                <div
                  key={alias.id}
                  className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 dark:border-ui-border"
                >
                  <span className="flex-1 truncate text-sm text-slate-700 dark:text-ui-secondary">
                    {alias.alias}
                  </span>
                  <IconButton
                    size="small"
                    aria-label={zh('删除别名', 'Delete alias')}
                    onClick={async () => {
                      setAliasError('')
                      try {
                        await onDeleteAlias?.(alias.id)
                        setAliasRows((prev) => prev.filter((row) => row.id !== alias.id))
                      } catch (err) {
                        setAliasError(getErrorMessage(err))
                      }
                    }}
                  >
                    <DeleteOutlineIcon fontSize="inherit" />
                  </IconButton>
                </div>
              ))
            )}
          </div>
          <div className="mt-3 flex gap-2">
            <TextField
              size="small"
              fullWidth
              value={aliasInput}
              onChange={(event) => {
                setAliasInput(event.target.value)
                setAliasNotice('')
                setAliasError('')
              }}
              placeholder={zh('新增写法，多个用逗号分隔', 'Add spellings, comma separated')}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return
                event.preventDefault()
                void handleSubmitAliases()
              }}
            />
            <Button
              size="small"
              variant="contained"
              disableElevation
              disabled={aliasBusy || !aliasInput.trim() || !aliasTag}
              onClick={() => void handleSubmitAliases()}
              sx={compactButtonSx}
            >
              {zh('添加', 'Add')}
            </Button>
          </div>
          {aliasNotice && (
            <div className="mt-2 text-xs text-amber-600 dark:text-amber-300">{aliasNotice}</div>
          )}
          {aliasError && (
            <div className="mt-2 text-sm text-rose-600 dark:text-rose-300">{aliasError}</div>
          )}
        </AppModal>
      )}
      {mergeLogsOpen && (
        <AppModal
          ariaLabel={zh('合并记录', 'Merge history')}
          className="px-4"
          closeDisabled={undoingLogId !== null}
          contentClassName="w-full max-w-md rounded-2xl bg-white dark:bg-ui-surface p-5 shadow-xl"
          onClose={() => setMergeLogsOpen(false)}
          zIndex={1400}
        >
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900 dark:text-ui-text">
              {zh('合并记录', 'Merge history')}
            </h3>
            <IconButton
              size="small"
              disabled={undoingLogId !== null}
              onClick={() => setMergeLogsOpen(false)}
              aria-label={zh('关闭合并记录', 'Close merge history')}
            >
              <CloseOutlinedIcon fontSize="small" />
            </IconButton>
          </div>
          <div className="max-h-[50vh] space-y-2 overflow-y-auto">
            {mergeLogsBusy ? (
              <div className="text-xs text-slate-400 dark:text-ui-faint">{zh('加载中…', 'Loading...')}</div>
            ) : mergeLogs.length === 0 ? (
              <div className="text-xs text-slate-400 dark:text-ui-faint">
                {zh('还没有合并记录', 'No merges yet')}
              </div>
            ) : (
              mergeLogs.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-lg border border-slate-200 px-3 py-2 dark:border-ui-border"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm text-slate-700 dark:text-ui-secondary">
                      {zh(
                        `${entry.source_names || ''} → ${entry.target_name || ''}`,
                        `${entry.source_names || ''} → ${entry.target_name || ''}`
                      )}
                    </span>
                    <Button
                      size="small"
                      variant="outlined"
                      disabled={entry.undone || undoingLogId === entry.id}
                      onClick={async () => {
                        setMergeLogsError('')
                        setUndoingLogId(entry.id)
                        try {
                          await onUndoMerge?.(entry.id)
                          setMergeLogs((prev) =>
                            prev.map((row) =>
                              row.id === entry.id ? { ...row, undone: true } : row
                            )
                          )
                        } catch (err) {
                          setMergeLogsError(getErrorMessage(err))
                        } finally {
                          setUndoingLogId(null)
                        }
                      }}
                      sx={compactButtonSx}
                    >
                      {entry.undone
                        ? zh('已撤销', 'Undone')
                        : undoingLogId === entry.id
                          ? zh('撤销中…', 'Undoing...')
                          : zh('撤销', 'Undo')}
                    </Button>
                  </div>
                  <div className="mt-1 text-xs text-slate-400 dark:text-ui-faint">
                    {String(entry.created_at || '').replace('T', ' ').slice(0, 19)}
                  </div>
                </div>
              ))
            )}
          </div>
          {mergeLogsError && (
            <div className="mt-2 text-sm text-rose-600 dark:text-rose-300">{mergeLogsError}</div>
          )}
        </AppModal>
      )}
    </AppModal>
  )
}