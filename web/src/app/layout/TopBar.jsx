import { isActorListTab } from '@/utils/actorTabs'
import FavoriteRatingFilter from '@/features/favorites/components/FavoriteRatingFilter'
import Tooltip from '@/shared/ui/Tooltip'
import {
  countIdolFilterConditions,
  readIdolFilterPresets,
  removeIdolFilterPreset,
  upsertIdolFilterPreset,
  writeIdolFilterPresets,
} from '@/features/jav/idolFilterPresets'
import VideoDirectoryFilter from '@/features/video/components/VideoDirectoryFilter'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import FavoriteBorderRoundedIcon from '@mui/icons-material/FavoriteBorderRounded'
import FavoriteRoundedIcon from '@mui/icons-material/FavoriteRounded'
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined'
import BlockRoundedIcon from '@mui/icons-material/BlockRounded'
import LibraryAddCheckOutlinedIcon from '@mui/icons-material/LibraryAddCheckOutlined'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import PushPinRoundedIcon from '@mui/icons-material/PushPinRounded'
import EditRoundedIcon from '@mui/icons-material/EditRounded'
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded'
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined'
import FolderRoundedIcon from '@mui/icons-material/FolderRounded'
import SearchIcon from '@mui/icons-material/Search'
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined'
import ShuffleOutlinedIcon from '@mui/icons-material/ShuffleOutlined'
import SyncRoundedIcon from '@mui/icons-material/SyncRounded'
import { Button, Divider, IconButton, Menu, MenuItem, Popper, Slider } from '@mui/material'
import {
  formatIdolProfileFilterRange,
  IDOL_PROFILE_FILTER_DEFINITIONS,
  normalizeIdolProfileFilters,
} from '@/constants/jav'
import { countPresetConditions } from '@/features/jav/filterPresets'
import { zh } from '@/utils/i18n'

function isModifiedClick(event) {
  return Boolean(
    event &&
      (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
  )
}

function FilterChip({ label, onRemove, pinned, onTogglePin }) {
  return (
    <span className={`filter-chip ${pinned ? 'filter-chip--pinned' : ''}`}>
      {onTogglePin ? (
        <button
          type="button"
          className="filter-chip__toggle"
          title={pinned ? zh('点击取消固定', 'Click to unpin') : zh('点击固定', 'Click to pin')}
          onClick={onTogglePin}
          onKeyDown={(event) => {
            // Keep native button activation from triggering page-wide shortcuts.
            if (event.key === ' ' || event.key === 'Enter') event.stopPropagation()
          }}
          aria-label={zh(`固定筛选条件 ${label}`, `Pin filter ${label}`)}
          aria-pressed={Boolean(pinned)}
        >
          <span className="filter-chip__label">{label}</span>
          {pinned ? <PushPinRoundedIcon sx={{ fontSize: 16, flexShrink: 0 }} /> : null}
        </button>
      ) : (
        <span className="filter-chip__label filter-chip__static">{label}</span>
      )}
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          className="filter-chip__remove"
          aria-label={zh(`删除筛选条件 ${label}`, `Remove filter ${label}`)}
        >
          <CloseRoundedIcon fontSize="inherit" />
        </button>
      ) : null}
    </span>
  )
}

function IdolProfileFilter({ definition, value, onChange }) {
  const anchorRef = useRef(null)
  const closeTimerRef = useRef(null)
  const draggingRef = useRef(false)
  const pointerInsideRef = useRef(false)
  const [open, setOpen] = useState(false)
  const [draftEnabled, setDraftEnabled] = useState(value.enabled)
  const [draftRange, setDraftRange] = useState([value.min, value.max])
  const label = zh(definition.label[0], definition.label[1])
  const rangeLabel = formatIdolProfileFilterRange(
    definition,
    { enabled: draftEnabled, min: draftRange[0], max: draftRange[1] },
    zh
  )

  const cancelClose = () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
    closeTimerRef.current = null
    setOpen(true)
  }
  const scheduleClose = () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      if (draggingRef.current || pointerInsideRef.current) return
      setOpen(false)
    }, 0)
  }
  const handleMouseEnter = () => {
    pointerInsideRef.current = true
    cancelClose()
  }
  const handleMouseLeave = () => {
    pointerInsideRef.current = false
    scheduleClose()
  }

  useEffect(
    () => () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
    },
    []
  )

  useEffect(() => {
    if (draggingRef.current) return
    setDraftEnabled(value.enabled)
    setDraftRange([value.min, value.max])
  }, [value.enabled, value.max, value.min])

  useEffect(() => {
    if (!open) return undefined
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !draggingRef.current) setOpen(false)
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open])

  return (
    <div
      className="idol-profile-filter"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onFocusCapture={cancelClose}
      onBlurCapture={scheduleClose}
    >
      <button
        ref={anchorRef}
        type="button"
        className={`filter-action-button ${draftEnabled ? 'filter-action-button--active' : ''}`}
        onClick={cancelClose}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <span className="idol-profile-filter__label">{label}</span>
        {draftEnabled ? <span className="idol-profile-filter__range">{rangeLabel}</span> : null}
      </button>
      <Popper
        open={open}
        anchorEl={anchorRef.current}
        placement="bottom-start"
        modifiers={[{ name: 'offset', options: { offset: [0, 0] } }]}
        sx={{ zIndex: 60 }}
      >
        <div
          className="idol-profile-filter__popover-hitbox"
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          onFocusCapture={cancelClose}
          onBlurCapture={scheduleClose}
        >
          <div
            className="idol-profile-filter__popover"
            role="dialog"
            aria-label={zh(`${label}筛选`, `${label} filter`)}
          >
            <div className="idol-profile-filter__popover-header">
              <span>{rangeLabel}</span>
              {draftEnabled ? (
                <button
                  type="button"
                  className="idol-profile-filter__clear"
                  onClick={() => {
                    draggingRef.current = false
                    setDraftEnabled(false)
                    setDraftRange([definition.min, definition.max])
                    setOpen(false)
                    onChange?.(definition.key, {
                      enabled: false,
                      min: definition.min,
                      max: definition.max,
                    })
                  }}
                >
                  {zh('清除', 'Clear')}
                </button>
              ) : null}
            </div>
            <Slider
              value={draftRange}
              onPointerDown={() => {
                draggingRef.current = true
                setDraftEnabled(true)
              }}
              onChange={(_, range) => {
                if (Array.isArray(range)) {
                  setDraftEnabled(true)
                  setDraftRange(range)
                }
              }}
              onChangeCommitted={(_, range) => {
                const wasDragging = draggingRef.current
                draggingRef.current = false
                if (Array.isArray(range)) {
                  setDraftEnabled(true)
                  setDraftRange(range)
                  onChange?.(definition.key, {
                    enabled: true,
                    min: range[0],
                    max: range[1],
                  })
                }
                if (wasDragging && !pointerInsideRef.current) scheduleClose()
              }}
              min={definition.min}
              max={definition.max}
              step={definition.step}
              disableSwap
              getAriaLabel={(index) =>
                index === 0
                  ? zh(`最低${label}`, `Minimum ${label}`)
                  : zh(`最高${label}`, `Maximum ${label}`)
              }
              sx={{
                width: '100%',
                color: draftEnabled ? 'primary.main' : '#94a3b8',
                p: 0,
                height: 4,
                '& .MuiSlider-rail, & .MuiSlider-track': { height: 4 },
                '& .MuiSlider-thumb': { width: 12, height: 12 },
                '& .MuiSlider-thumb::after': { width: 20, height: 20 },
              }}
            />
          </div>
        </div>
      </Popper>
    </div>
  )
}

// Saved idol-filter presets: pick one to apply, or store the current profile
// filters under a name. Storage is local, like the JAV presets.
function IdolFilterPresetMenu({
  filters,
  favoriteGroupId = null,
  favorite = false,
  favoriteExclude = false,
  onChange,
  onFavoriteChange,
  onFavoriteExcludeChange,
  onFavoriteGroupChange,
}) {
  const anchorRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [presets, setPresets] = useState(() => readIdolFilterPresets())

  const save = () => {
    const name = window.prompt(zh('预设名称', 'Preset name'))
    if (!name) return
    const next = writeIdolFilterPresets(
      upsertIdolFilterPreset(presets, name, {
        filters,
        favoriteGroupId,
        favorite,
        favoriteExclude,
      })
    )
    setPresets(next)
    setOpen(false)
  }

  const apply = (preset) => {
    const next = normalizeIdolProfileFilters(preset.filters)
    IDOL_PROFILE_FILTER_DEFINITIONS.forEach((definition) => {
      onChange?.(definition.key, next[definition.key])
    })
    onFavoriteChange?.(Boolean(preset.favorite))
    onFavoriteExcludeChange?.(!preset.favorite && Boolean(preset.favoriteExclude))
    onFavoriteGroupChange?.(Number(preset.favoriteGroupId) > 0 ? Number(preset.favoriteGroupId) : null)
    setOpen(false)
  }

  const drop = (event, preset) => {
    event.stopPropagation()
    setPresets(writeIdolFilterPresets(removeIdolFilterPreset(presets, preset.id)))
  }

  return (
    <div ref={anchorRef} className="relative shrink-0">
      <button
        type="button"
        className="filter-clear-button"
        onClick={() => setOpen((current) => !current)}
        title={zh('保存或应用女优筛选预设', 'Save or apply idol filter presets')}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {zh('预设', 'Presets')}
        <ExpandMoreRoundedIcon fontSize="inherit" />
      </button>
      <Menu
        anchorEl={anchorRef.current}
        open={open}
        onClose={() => setOpen(false)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <MenuItem onClick={save} sx={{ fontSize: '0.82rem' }}>
          {zh('保存当前条件…', 'Save current filters…')}
        </MenuItem>
        {presets.length > 0 ? <Divider sx={{ my: 0.5 }} /> : null}
        {presets.map((preset) => (
          <MenuItem key={preset.id} onClick={() => apply(preset)}>
            <span className="min-w-0 flex-1 truncate">{preset.name}</span>
            <span className="ml-3 shrink-0 text-xs text-slate-400 dark:text-ui-faint">
              {zh(
                `${countIdolFilterConditions(preset)} 项`,
                `${countIdolFilterConditions(preset)} filters`
              )}
            </span>
            <button
              type="button"
              className="ml-2 shrink-0 text-xs text-slate-400 hover:text-red-500"
              onClick={(event) => drop(event, preset)}
              aria-label={zh('删除预设', 'Delete preset')}
            >
              ×
            </button>
          </MenuItem>
        ))}
      </Menu>
    </div>
  )
}

// 引退筛选：全部 / 已引退 / 在役，放在预设左边。
function IdolRetiredFilter({ value = '', onChange }) {
  const [anchorEl, setAnchorEl] = useState(null)
  const options = [
    { value: '', label: zh('全部', 'Any status') },
    { value: 'active', label: zh('在役', 'Active') },
    { value: 'retired', label: zh('引退', 'Retired') },
  ]
  const current = options.find((option) => option.value === (value || '')) || options[0]
  const label = value ? current.label : zh('引退状态', 'Retirement')
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        className={`filter-clear-button${value ? ' filter-clear-button--active' : ''}`}
        onClick={(event) => setAnchorEl(event.currentTarget)}
        title={zh('按是否引退筛选女优', 'Filter idols by retirement')}
        aria-haspopup="menu"
        aria-expanded={Boolean(anchorEl)}
      >
        {label}
        <ExpandMoreRoundedIcon fontSize="inherit" />
      </button>
      <Menu
        anchorEl={anchorEl}
        open={Boolean(anchorEl)}
        onClose={() => setAnchorEl(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        {options.map((option) => (
          <MenuItem
            key={option.value || 'any'}
            selected={(value || '') === option.value}
            sx={{ fontSize: '0.82rem' }}
            onClick={() => {
              onChange?.(option.value)
              setAnchorEl(null)
            }}
          >
            {option.label}
          </MenuItem>
        ))}
      </Menu>
    </div>
  )
}

function IdolFavoriteToggle({ value, onChange, compact = false }) {
  if (compact) {
    return (
      <button
        type="button"
        onClick={() => onChange?.(!value)}
        aria-pressed={Boolean(value)}
        title={
          value
            ? zh('只显示收藏夹里的女优（点击取消）', 'Only favorites (click to clear)')
            : zh('只显示收藏夹里的女优', 'Only idols in your favorites')
        }
        className={`flex h-[30px] items-center gap-1 rounded border px-2 text-[11px] transition ${
          value
            ? 'border-rose-500 bg-rose-500/15 text-rose-600 dark:text-rose-300'
            : 'border-gray-200 text-gray-600 hover:bg-gray-100 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover'
        }`}
      >
        {value ? <FavoriteRoundedIcon sx={{ fontSize: 14 }} /> : <FavoriteBorderRoundedIcon sx={{ fontSize: 14 }} />}
        {zh('只看收藏', 'Favorites only')}
      </button>
    )
  }
  return (
    <button
      type="button"
      onClick={() => onChange?.(!value)}
      aria-pressed={Boolean(value)}
      title={
        value
          ? zh('只看收藏夹里的女优（点击取消）', 'Only favorites (click to clear)')
          : zh('只看收藏夹里的女优', 'Only idols in your favorites')
      }
      className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[12px] transition ${
        value
          ? 'border-rose-500 bg-rose-500/15 text-rose-600 dark:text-rose-300'
          : 'border-zinc-300 text-zinc-600 hover:bg-zinc-100 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover'
      }`}
    >
      {value ? <FavoriteRoundedIcon sx={{ fontSize: 14 }} /> : <FavoriteBorderRoundedIcon sx={{ fontSize: 14 }} />}
      {zh('收藏', 'Favorites')}
    </button>
  )
}

function IdolProfileFilters({
  filters,
  retired,
  onChange,
  onRetiredChange,
  favorite = false,
  onFavoriteChange,
  favoriteExclude = false,
  onFavoriteExcludeChange,
  favoriteGroupId = null,
  onFavoriteGroupChange,
  showClear,
  onClear,
}) {
  const normalized = useMemo(() => normalizeIdolProfileFilters(filters), [filters])

  return (
    <div className="idol-profile-filters" aria-label={zh('女优资料筛选', 'Idol profile filters')}>
      {IDOL_PROFILE_FILTER_DEFINITIONS.map((definition) => (
        <IdolProfileFilter
          key={definition.key}
          definition={definition}
          value={normalized[definition.key]}
          onChange={onChange}
        />
      ))}
      <IdolRetiredFilter value={retired} onChange={onRetiredChange} />
      <IdolFilterPresetMenu
        filters={normalized}
        favorite={favorite}
        favoriteExclude={favoriteExclude}
        favoriteGroupId={favoriteGroupId}
        onChange={onChange}
        onFavoriteChange={onFavoriteChange}
        onFavoriteExcludeChange={onFavoriteExcludeChange}
        onFavoriteGroupChange={onFavoriteGroupChange}
      />
      {showClear ? (
        <button
          type="button"
          className="filter-clear-button idol-profile-filters__clear"
          onClick={onClear}
        >
          {zh('清空', 'Clear')}
        </button>
      ) : null}
    </div>
  )
}

function SelectionMenu({
  onSelectPage,
  onDeselectPage,
  onSelectAll,
  onDeselectAll,
  pageAvailable,
  allAvailable,
  busy,
}) {
  const [anchorEl, setAnchorEl] = useState(null)
  const label = zh('多选菜单', 'Selection menu')
  const actions = [
    { label: zh('选中本页', 'Select page'), action: onSelectPage, disabled: !pageAvailable },
    { label: zh('取消本页', 'Deselect page'), action: onDeselectPage, disabled: !pageAvailable },
    { label: zh('选中全部', 'Select all'), action: onSelectAll, disabled: !allAvailable },
    { label: zh('取消全部', 'Deselect all'), action: onDeselectAll, disabled: !allAvailable },
  ]
  return (
    <>
      <Tooltip title={label} arrow>
        <span className="inline-flex">
          <IconButton
            size="small"
            color="primary"
            onClick={(event) => setAnchorEl(event.currentTarget)}
            disabled={busy}
            aria-label={label}
            aria-haspopup="menu"
            aria-expanded={Boolean(anchorEl)}
            sx={{ width: 24, height: 24 }}
          >
            <LibraryAddCheckOutlinedIcon sx={{ fontSize: 18 }} />
          </IconButton>
        </span>
      </Tooltip>
      <Menu
        open={Boolean(anchorEl)}
        anchorEl={anchorEl}
        onClose={() => setAnchorEl(null)}
        disableScrollLock
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        MenuListProps={{ dense: true, 'aria-label': label }}
      >
        {actions.map(({ label: text, action, disabled }) => (
          <MenuItem
            key={text}
            disabled={busy || disabled}
            onClick={() => {
              setAnchorEl(null)
              action?.()
            }}
          >
            {text}
          </MenuItem>
        ))}
      </Menu>
    </>
  )
}

function JavFilterPresetMenu({ presets = [], onApply }) {
  const anchorRef = useRef(null)
  const [open, setOpen] = useState(false)
  const list = Array.isArray(presets) ? presets : []
  if (list.length === 0) return null

  return (
    <div ref={anchorRef} className="relative shrink-0">
      <button
        type="button"
        className="filter-clear-button"
        onClick={() => setOpen((current) => !current)}
        title={zh('应用已保存的筛选条件', 'Apply a saved filter preset')}
        aria-label={zh('应用已保存的筛选条件', 'Apply a saved filter preset')}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {zh('预设', 'Presets')}
        <ExpandMoreRoundedIcon fontSize="inherit" />
      </button>
      <Menu
        anchorEl={anchorRef.current}
        open={open}
        onClose={() => setOpen(false)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <MenuItem disabled sx={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '.08em' }}>
          {zh('已保存的筛选条件', 'Saved filter presets')}
        </MenuItem>
        {list.map((preset) => (
          <MenuItem
            key={preset.id}
            onClick={() => {
              setOpen(false)
              onApply?.(preset)
            }}
          >
            <span className="min-w-0 flex-1 truncate">{preset.name}</span>
            <span className="ml-3 shrink-0 text-xs text-slate-400 dark:text-ui-faint">
              {zh(
                `${countPresetConditions(preset.query)} 项`,
                `${countPresetConditions(preset.query)} filters`
              )}
            </span>
          </MenuItem>
        ))}
      </Menu>
    </div>
  )
}

export default function TopBar({
  favoriteEntityType = 'idol',
  favoriteGroups = [],
  favoriteGroupsError = null,
  favoriteGroupsLoading = false,
  favoriteManagerOpen = false,
  onSyncFavoriteLtxlib = null,
  favoriteRatingEnabled = false,
  favoriteRatingMin = 0.5,
  favoriteRatingMax = 5,
  idolProfileFilters = {},
  studioMovieType = '',
  onStudioMovieTypeChange,
  idolRetired = '',
  idolFavorite = false,
  onIdolFavoriteChange = null,
  idolFavoriteExclude = false,
  onIdolFavoriteExcludeChange = null,
  idolFavoriteGroupId = null,
  onIdolFavoriteGroupChange = null,
  javFavorite = false,
  javFavoriteExclude = false,
  javFavoriteActress = false,
  javFavoriteActressExclude = false,
  onJavFavoriteChange = null,
  onJavFavoriteExcludeChange = null,
  onJavFavoriteActressChange = null,
  onJavFavoriteActressExcludeChange = null,
  buildFavoriteGroupUrl,
  filterItems = [],
  pinnedItems = [],
  onTogglePin = null,
  javTagFilter = null,
  hasActiveControlFilter = false,
  isJavMode,
  javFilterPresets = [],
  javSearchHref,
  javSearchInput,
  javTab,
  statsOpen = false,
  historyOpen = false,
  onOpenVideoDuplicates,
  onOpenOneStarCleanup,
  onClearFilters,
  onApplyJavFilterPreset,
  onFavoriteGroupSelect,
  onFavoriteRatingEnabledChange,
  onFavoriteRatingRangeChange,
  onIdolProfileFilterChange,
  onIdolRetiredChange,
  onHome,
  onRandomClick,
  onOpenFavoriteGroups,
  onOpenFilterEditor,
  onOpenFavoriteManager,
  onSearchInputChange,
  onSubmitSearch,
  onOpenSelectionOps,
  onClearSelection,
  onSelectPage,
  onDeselectPage,
  onSelectAll,
  onDeselectAll,
  selectionPageAvailable = false,
  selectionAllAvailable = false,
  selectionBusy = false,
  searchHref,
  searchInput,
  selectedCount = 0,
  selectedFavoriteGroupId = null,
}) {
  const headerRef = useRef(null)
  const favoriteMenuRef = useRef(null)
  const [favoriteMenuOpen, setFavoriteMenuOpen] = useState(false)
  const [ltxlibSyncingKeys, setLtxlibSyncingKeys] = useState({})
  const [ltxlibAllIdolsSyncing, setLtxlibAllIdolsSyncing] = useState(false)
  const canSyncLtxlib = favoriteEntityType === 'jav' || favoriteEntityType === 'idol'

  const handleSyncAllIdolsLtxlib = useCallback(async () => {
    if (!onSyncFavoriteLtxlib || favoriteEntityType !== 'idol' || ltxlibAllIdolsSyncing) return
    setLtxlibAllIdolsSyncing(true)
    try {
      await onSyncFavoriteLtxlib('idol', null)
    } finally {
      setLtxlibAllIdolsSyncing(false)
    }
  }, [favoriteEntityType, ltxlibAllIdolsSyncing, onSyncFavoriteLtxlib])

  const handleSyncFavoriteGroupLtxlib = useCallback(
    async (group) => {
      const groupId = Number(group?.id)
      if (!onSyncFavoriteLtxlib || !groupId || !canSyncLtxlib) return
      const key = `${favoriteEntityType}-${groupId}`
      setLtxlibSyncingKeys((current) => ({ ...current, [key]: true }))
      try {
        await onSyncFavoriteLtxlib(favoriteEntityType, group)
      } finally {
        setLtxlibSyncingKeys((current) => {
          const next = { ...current }
          delete next[key]
          return next
        })
      }
    },
    [canSyncLtxlib, favoriteEntityType, onSyncFavoriteLtxlib]
  )

  const selectedFavoriteGroup = useMemo(() => {
    const selectedId = Number(selectedFavoriteGroupId)
    if (!Number.isFinite(selectedId) || selectedId <= 0) return null
    return favoriteGroups.find((group) => Number(group?.id) === selectedId) || null
  }, [favoriteGroups, selectedFavoriteGroupId])

  const favoriteLabel = useMemo(() => {
    switch (favoriteEntityType) {
      case 'jav':
        return zh('作品收藏夹', 'Work favorites')
      case 'studio':
        return zh('片商收藏夹', 'Studio favorites')
      case 'series':
        return zh('系列收藏夹', 'Series favorites')
      case 'video':
        return zh('视频收藏夹', 'Video favorites')
      default:
        return zh('女优收藏夹', 'Idol favorites')
    }
  }, [favoriteEntityType])

  useEffect(() => {
    const updateHeight = () => {
      const height = headerRef.current?.getBoundingClientRect().height || 0
      document.documentElement.style.setProperty('--topbar-height', `${Math.round(height)}px`)
    }
    updateHeight()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(updateHeight) : null
    if (headerRef.current) observer?.observe(headerRef.current)
    window.addEventListener('resize', updateHeight)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', updateHeight)
    }
  }, [])

  useEffect(() => {
    if (!favoriteMenuOpen || favoriteManagerOpen) return undefined
    const handlePointerDown = (event) => {
      if (favoriteMenuRef.current?.contains(event.target)) return
      setFavoriteMenuOpen(false)
    }
    const handleKeyDown = (event) => {
      if (event.key !== 'Escape') return
      setFavoriteMenuOpen(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [favoriteManagerOpen, favoriteMenuOpen])

  const activeSearchInput = isJavMode ? javSearchInput : searchInput
  const activeSearchHref = isJavMode ? javSearchHref : searchHref
  const isJavDownload = isJavMode && javTab === 'download'
  const activeSelectedCount = Number(selectedCount)
  const hasSelection =
    (!isJavMode || javTab === 'list') &&
    Number.isFinite(activeSelectedCount) &&
    activeSelectedCount > 0
  const placeholder = historyOpen
    ? zh('在播放历史里搜索', 'Search watch history')
    : statsOpen
      ? zh('在统计里搜索', 'Search statistics')
      : isJavMode
    ? javTab === 'actor'
      ? zh('搜索男优名称', 'Search actor name')
      : javTab === 'idol'
        ? zh('搜索女优名称', 'Search idol name')
        : javTab === 'studio'
          ? zh('搜索片商名称', 'Search studio name')
          : javTab === 'series'
            ? zh('搜索系列名称', 'Search series name')
            : zh('搜索番号或标题', 'Search code or title')
    : zh('搜索文件名', 'Search filename')
  const isStatsTab = Boolean(statsOpen) || (isJavMode && javTab === 'stats')
  // 历史页也是独立页面：不显示列表的筛选/操作按钮
  const isStandalonePage = isStatsTab || Boolean(historyOpen)
  const showFilterCluster =
    !isJavDownload &&
    !isStandalonePage &&
    (filterItems.length > 0 ||
      Boolean(onOpenFilterEditor) ||
      ((!isJavMode || !isActorListTab(javTab)) && hasActiveControlFilter))

  return (
    <header
      ref={headerRef}
      className={`filter-topbar ${favoriteMenuOpen ? 'filter-topbar--menu-open' : ''}`}
    >
      <div className="filter-topbar__body">
        <button
          type="button"
          onClick={onHome}
          className="filter-topbar__brand"
          aria-label={zh('返回当前页面首页', 'Return to current section home')}
        >
          JavBoss
        </button>
        <div
          className={`filter-topbar__controls ${isJavMode && javTab === 'studio' ? 'flex-wrap' : ''}`}
        >
          {!isJavDownload && !isStandalonePage ? (
            <div
              ref={favoriteMenuRef}
              className="relative -ml-1 mr-4 shrink-0 border-r border-slate-200 pr-4 dark:border-ui-border"
            >
              <button
                type="button"
                className={`filter-action-button favorite-menu-trigger ${selectedFavoriteGroup ? 'favorite-menu-trigger--selected' : ''}`}
                onClick={() => {
                  setFavoriteMenuOpen((open) => !open)
                  if (!favoriteMenuOpen) onOpenFavoriteGroups?.()
                }}
                aria-label={favoriteLabel}
                aria-haspopup="dialog"
                aria-expanded={favoriteMenuOpen}
                title={selectedFavoriteGroup?.name || favoriteLabel}
              >
                <FolderOutlinedIcon fontSize="small" />
                {selectedFavoriteGroup ? (
                  <span className="max-w-28 truncate">{selectedFavoriteGroup.name}</span>
                ) : null}
                <ExpandMoreRoundedIcon
                  fontSize="small"
                  className="favorite-menu-trigger__chevron"
                />
              </button>
              {favoriteMenuOpen ? (
                <FavoriteGroupMenu
                  title={favoriteLabel}
                  groups={favoriteGroups}
                  selectedGroupId={selectedFavoriteGroupId}
                  loading={favoriteGroupsLoading}
                  error={favoriteGroupsError}
                  buildGroupUrl={buildFavoriteGroupUrl}
                  onSelect={(groupId) => {
                    onFavoriteGroupSelect?.(groupId)
                    setFavoriteMenuOpen(false)
                  }}
                  onOpenManager={(group) => onOpenFavoriteManager?.(group)}
                  onSyncGroup={
                    canSyncLtxlib && favoriteEntityType === 'jav'
                      ? handleSyncFavoriteGroupLtxlib
                      : null
                  }
                  syncingKeys={ltxlibSyncingKeys}
                  syncKeyPrefix={favoriteEntityType}
                  onSyncAllIdols={
                    favoriteEntityType === 'idol' ? handleSyncAllIdolsLtxlib : null
                  }
                  syncingAllIdols={ltxlibAllIdolsSyncing}
                  showFavoriteOnly={favoriteEntityType === 'idol' || favoriteEntityType === 'jav'}
                  favoriteOnly={favoriteEntityType === 'jav' ? javFavorite : idolFavorite}
                  onToggleFavoriteOnly={
                    favoriteEntityType === 'jav' ? onJavFavoriteChange : onIdolFavoriteChange
                  }
                  favoriteExclude={
                    favoriteEntityType === 'jav' ? javFavoriteExclude : idolFavoriteExclude
                  }
                  onToggleFavoriteExclude={
                    favoriteEntityType === 'jav'
                      ? onJavFavoriteExcludeChange
                      : onIdolFavoriteExcludeChange
                  }
                  favoriteExcludeLabel={
                    favoriteEntityType === 'idol'
                      ? zh('排除女优收藏', 'Exclude favorite idols')
                      : zh('排除作品收藏', 'Exclude favorite works')
                  }
                  showFavoriteActress={favoriteEntityType === 'jav'}
                  favoriteActress={javFavoriteActress}
                  onToggleFavoriteActress={onJavFavoriteActressChange}
                  showFavoriteActressExclude={favoriteEntityType === 'jav'}
                  favoriteActressExclude={javFavoriteActressExclude}
                  onToggleFavoriteActressExclude={onJavFavoriteActressExcludeChange}
                />
              ) : null}
            </div>
          ) : null}
          {!isJavDownload ? (
            <form onSubmit={onSubmitSearch} className="filter-search form-field-group">
              <input
                className="form-field-input"
                value={activeSearchInput}
                onChange={(event) => onSearchInputChange?.(event.target.value)}
                placeholder={placeholder}
                aria-label={placeholder}
              />
              {activeSearchInput ? (
                <button
                  type="button"
                  onClick={() => onSearchInputChange?.('')}
                  aria-label={zh('清空搜索', 'Clear search')}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-200 hover:text-slate-600 dark:hover:bg-ui-hover dark:hover:text-ui-text"
                >
                  <CloseRoundedIcon sx={{ fontSize: 16 }} />
                </button>
              ) : null}
              <Button
                component="a"
                href={activeSearchHref}
                type="submit"
                variant="contained"
                size="small"
                onClick={(event) => {
                  if (isModifiedClick(event)) return
                  event.preventDefault()
                  onSubmitSearch?.(event)
                }}
                sx={{ minWidth: 34, width: 34, height: 30, p: 0, borderRadius: '8px' }}
                aria-label={zh('应用搜索', 'Apply search')}
              >
                <SearchIcon sx={{ fontSize: 17 }} />
              </Button>
            </form>
          ) : null}

          {!isStandalonePage && (!isJavMode || javTab === 'list') ? (
            <FavoriteRatingFilter
              enabled={favoriteRatingEnabled}
              min={favoriteRatingMin}
              max={favoriteRatingMax}
              onEnabledChange={onFavoriteRatingEnabledChange}
              onRangeChange={onFavoriteRatingRangeChange}
            />
          ) : null}

          {isJavMode && javTab === 'idol' && !isStandalonePage ? (
            <IdolProfileFilters
              filters={idolProfileFilters}
              retired={idolRetired}
              favorite={idolFavorite}
              favoriteExclude={idolFavoriteExclude}
              favoriteGroupId={idolFavoriteGroupId}
              onChange={onIdolProfileFilterChange}
              onRetiredChange={onIdolRetiredChange}
              onFavoriteChange={onIdolFavoriteChange}
              onFavoriteExcludeChange={onIdolFavoriteExcludeChange}
              onFavoriteGroupChange={onIdolFavoriteGroupChange}
              showClear={hasActiveControlFilter}
              onClear={onClearFilters}
            />
          ) : null}

          {isJavMode && javTab === 'studio' && !isStandalonePage ? (
            <div
              role="group"
              aria-label={zh('片商作品类型', 'Studio movie type')}
              className="inline-flex h-[34px] shrink-0 divide-x overflow-hidden rounded-lg border border-gray-200 bg-white text-xs dark:divide-ui-border dark:border-ui-border dark:bg-ui-surface"
            >
              {[
                ['', zh('全部', 'All')],
                ['censored', zh('有码', 'Censored')],
                ['uncensored', zh('无码', 'Uncensored')],
              ].map(([value, label]) => (
                <button
                  key={value || 'all'}
                  type="button"
                  aria-pressed={studioMovieType === value}
                  onClick={() => onStudioMovieTypeChange?.(value)}
                  className="px-2 font-medium text-gray-600 hover:bg-gray-50 focus-visible:outline-offset-[-2px] aria-pressed:bg-blue-50 aria-pressed:text-ui-primary-hover dark:text-ui-secondary dark:hover:bg-ui-hover dark:aria-pressed:bg-ui-blue-surface dark:aria-pressed:text-blue-300 sm:px-3"
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}

          {!isStandalonePage ? javTagFilter : null}
          {onRandomClick && !isStandalonePage ? (
            <button type="button" className="filter-action-button" onClick={onRandomClick}>
              <ShuffleOutlinedIcon fontSize="small" />
              <span>{zh('随机', 'Random')}</span>
            </button>
          ) : null}

          {!isJavMode && !isStandalonePage ? (
            <div className="relative shrink-0 border-l border-slate-200 pl-4 dark:border-ui-border">
              <VideoDirectoryFilter />
            </div>
          ) : null}

          {showFilterCluster ? (
            <div className="filter-topbar__filter-cluster">
              {filterItems.length > 0 ? (
                <div
                  className="filter-topbar__conditions"
                  aria-label={zh('当前筛选条件', 'Active filters')}
                >
                  {filterItems.map((item) => {
                    return (
                      <FilterChip
                        key={item.key}
                        label={item.label}
                        onRemove={item.onRemove}
                        pinned={Boolean(item.pinned)}
                        onTogglePin={
                          typeof item.onTogglePin === 'function'
                            ? item.onTogglePin
                            : item.pin && onTogglePin
                              ? () => onTogglePin(item.pin, item.label)
                              : undefined
                        }
                      />
                    )
                  })}
                </div>
              ) : null}

              {onApplyJavFilterPreset ? (
                <JavFilterPresetMenu
                  presets={javFilterPresets}
                  onApply={onApplyJavFilterPreset}
                />
              ) : null}

              {onOpenFilterEditor ? (
                <button
                  type="button"
                  className="filter-clear-button"
                  onClick={onOpenFilterEditor}
                  title={zh('编辑筛选条件', 'Edit filters')}
                  aria-label={zh('编辑筛选条件', 'Edit filters')}
                >
                  {zh('编辑', 'Edit')}
                </button>
              ) : null}

              {hasActiveControlFilter || filterItems.length > 0 ? (
                <button type="button" className="filter-clear-button" onClick={onClearFilters}>
                  {zh('清空', 'Clear')}
                </button>
              ) : null}

            </div>
          ) : null}

          {isJavMode && !isStandalonePage && javTab === 'list' && (onOpenVideoDuplicates || onOpenOneStarCleanup) ? (
            <div className="flex items-center" style={{ marginLeft: 'auto', marginRight: '12px' }}>
              {onOpenVideoDuplicates ? (
                <button
                  type="button"
                  className="filter-clear-button"
                  onClick={onOpenVideoDuplicates}
                  title={zh('检查同一作品有多个视频文件的情况', 'Find works that have several video files')}
                >
                  检查重复视频
                </button>
              ) : null}
              {onOpenOneStarCleanup ? (
                <button
                  type="button"
                  className="filter-clear-button filter-clear-button--warn"
                  onClick={onOpenOneStarCleanup}
                  title={zh('手动强制清理在库 1 星作品（不看时段）', 'Force-cleanup of 1-star works in library (ignore time window)')}
                  aria-label={zh('1星清理', '1-star cleanup')}
                >
                  {zh('1星清理', '1-star cleanup')}
                </button>
              ) : null}
            </div>
          ) : null}

          <div className="filter-topbar__actions">
            {/* Only the JAV works grid and the video grid render selection
                checkboxes; actor/series/studio covers have none, so a
                select-all button there would do nothing. */}
            {selectionPageAvailable && !isStandalonePage && (!isJavMode || javTab === 'list') ? (
              <button
                type="button"
                onClick={onSelectPage}
                disabled={selectionBusy}
                aria-label={zh('全选当前页', 'Select everything on this page')}
                title={zh('全选当前页显示的所有内容', 'Select everything currently shown on this page')}
                className="filter-clear-button"
              >
                {zh('全选', 'Select all')}
              </button>
            ) : null}
            {hasSelection ? (
              <div
                role="group"
                aria-label={zh('多选', 'Multiple selection')}
                className="inline-flex flex-wrap items-center gap-1 rounded-full border border-sky-100 bg-sky-50 px-1.5 py-1 dark:border-sky-800 dark:bg-sky-950"
              >
                <SelectionMenu
                  onSelectPage={onSelectPage}
                  onDeselectPage={onDeselectPage}
                  onSelectAll={onSelectAll}
                  onDeselectAll={onDeselectAll}
                  pageAvailable={selectionPageAvailable}
                  allAvailable={selectionAllAvailable}
                  busy={selectionBusy}
                />
                <span className="whitespace-nowrap px-1.5 text-xs font-medium text-sky-700 dark:text-sky-300">
                  {zh(`已选 ${activeSelectedCount} 项`, `${activeSelectedCount} selected`)}
                </span>
                <Button
                  variant="outlined"
                  size="small"
                  onClick={onOpenSelectionOps}
                  aria-label={zh('多选操作', 'Selection actions')}
                  className="topbar-selection-action"
                >
                  {zh('操作', 'Actions')}
                </Button>
                <Button
                  variant="text"
                  size="small"
                  onClick={onClearSelection}
                  className="topbar-selection-action"
                >
                  {zh('清空', 'Clear')}
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  )
}

function FavoriteGroupMenu({
  title,
  groups,
  selectedGroupId,
  loading,
  error,
  buildGroupUrl,
  onSelect,
  onOpenManager,
  onSyncGroup = null,
  syncingKeys = {},
  syncKeyPrefix = '',
  onSyncAllIdols = null,
  syncingAllIdols = false,
  showFavoriteOnly = false,
  favoriteOnly = false,
  onToggleFavoriteOnly = null,
  favoriteExclude = false,
  onToggleFavoriteExclude = null,
  favoriteExcludeLabel = '',
  showFavoriteActress = false,
  favoriteActress = false,
  onToggleFavoriteActress = null,
  showFavoriteActressExclude = false,
  favoriteActressExclude = false,
  onToggleFavoriteActressExclude = null,
}) {
  const list = Array.isArray(groups) ? groups : []
  const selected = Number(selectedGroupId) || null

  return (
    <div
      role="dialog"
      aria-label={title || zh('女优收藏夹', 'Idol favorites')}
      className="absolute left-0 top-full z-50 mt-2.5 flex max-h-[70vh] w-[40rem] max-w-[calc(100vw-8rem)] flex-col overflow-visible rounded border border-gray-200 bg-white text-left shadow-xl dark:border-ui-border dark:bg-ui-surface"
    >
      <span
        className="absolute left-4 top-0 h-0 w-0 -translate-y-full border-x-[10px] border-b-[10px] border-x-transparent border-b-gray-200 dark:border-b-ui-border"
        aria-hidden="true"
      />
      <span
        className="absolute left-[17px] top-px h-0 w-0 -translate-y-full border-x-[9px] border-b-[9px] border-x-transparent border-b-white dark:border-b-ui-surface"
        aria-hidden="true"
      />
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b bg-white px-3 py-2 dark:bg-ui-surface">
        <div className="min-w-[8rem] flex-1">
          <div className="flex min-h-[21px] flex-wrap items-center gap-1 text-xs leading-4">
            <span className="whitespace-nowrap font-semibold text-gray-700 dark:text-ui-secondary">
              {title || zh('女优收藏夹', 'Idol favorites')}
            </span>
            {selected ? (
              <button
                type="button"
                onClick={() => onSelect?.(null)}
                className="relative top-px shrink-0 rounded px-1.5 font-medium text-ui-primary hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ui-primary dark:text-blue-300 dark:hover:bg-ui-blue-hover"
              >
                {zh('取消筛选', 'Clear filter')}
              </button>
            ) : null}
          </div>
          <div className="truncate text-xs text-gray-500 dark:text-ui-faint">
            {loading
              ? zh('加载中…', 'Loading...')
              : zh(`${list.length} 个收藏夹`, `${list.length} favorites`)}
          </div>
        </div>
        <div className="flex max-w-full flex-wrap items-center justify-end gap-1">
          {showFavoriteActress ? (
            <button
              type="button"
              onClick={() => onToggleFavoriteActress?.(!favoriteActress)}
              aria-pressed={Boolean(favoriteActress)}
              title={
                favoriteActress
                  ? zh('只显示收藏女优的全部作品（点击取消）', 'Only works of favorited actresses (click to clear)')
                  : zh('只显示收藏女优的全部作品', 'Only works of favorited actresses')
              }
              className={`flex h-[30px] shrink-0 items-center gap-1 whitespace-nowrap rounded border px-2 text-[11px] transition ${
                favoriteActress
                  ? 'border-rose-500 bg-rose-500/15 text-rose-600 dark:text-rose-300'
                  : 'border-gray-200 text-gray-600 hover:bg-gray-100 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover'
              }`}
            >
              {favoriteActress ? (
                <FavoriteRoundedIcon sx={{ fontSize: 14 }} />
              ) : (
                <FavoriteBorderRoundedIcon sx={{ fontSize: 14 }} />
              )}
              {zh('收藏女优作品', 'Fav actress works')}
            </button>
          ) : null}
          {onSyncAllIdols ? (
            <button
              type="button"
              disabled={syncingAllIdols}
              onClick={() => onSyncAllIdols()}
              title={
                syncingAllIdols
                  ? zh('正在同步所有收藏女优到 ltxlib…', 'Syncing all favorited actresses to ltxlib…')
                  : zh(
                      '把所有收藏女优的出演作品同步到 ltxlib 片单「收藏女优作品」',
                      'Sync works of all favorited actresses to the ltxlib list “收藏女优作品”'
                    )
              }
              aria-label={zh('同步所有收藏女优到 ltxlib', 'Sync all favorited actresses to ltxlib')}
              className="flex h-[30px] shrink-0 items-center gap-1 whitespace-nowrap rounded border border-blue-200 bg-white px-2 text-[11px] text-ui-primary-hover transition hover:bg-blue-50 disabled:cursor-wait disabled:opacity-70 dark:border-ui-blue-border dark:bg-ui-surface dark:text-blue-300 dark:hover:bg-ui-blue-hover"
            >
              <SyncRoundedIcon
                sx={{ fontSize: 14 }}
                className={syncingAllIdols ? 'animate-spin' : undefined}
              />
              {syncingAllIdols ? zh('同步中…', 'Syncing…') : zh('全局同步LTX', 'Sync all LTX')}
            </button>
          ) : null}
          {showFavoriteOnly ? (
            <>
              <IdolFavoriteToggle value={favoriteOnly} onChange={onToggleFavoriteOnly} compact />
              <button
                type="button"
                onClick={() => onToggleFavoriteExclude?.(!favoriteExclude)}
                aria-pressed={Boolean(favoriteExclude)}
                aria-label={favoriteExcludeLabel || zh('排除作品收藏', 'Exclude favorite works')}
                title={
                  favoriteExclude
                    ? zh('已排除收藏（点击取消）', 'Favorited items excluded (click to clear)')
                    : favoriteExcludeLabel || zh('排除作品收藏', 'Exclude favorite works')
                }
                className={`flex h-[30px] shrink-0 items-center gap-1 whitespace-nowrap rounded border px-2 text-[11px] transition ${
                  favoriteExclude
                    ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    : 'border-gray-200 text-gray-600 hover:bg-gray-100 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover'
                }`}
              >
                {favoriteExclude ? (
                  <BlockRoundedIcon sx={{ fontSize: 14 }} />
                ) : (
                  <BlockOutlinedIcon sx={{ fontSize: 14 }} />
                )}
                {favoriteExcludeLabel || zh('排除作品收藏', 'Exclude favorite works')}
              </button>
              {showFavoriteActressExclude ? (
                <button
                  type="button"
                  onClick={() => onToggleFavoriteActressExclude?.(!favoriteActressExclude)}
                  aria-pressed={Boolean(favoriteActressExclude)}
                  aria-label={zh('排除女优收藏', 'Exclude favorite actresses')}
                  title={
                    favoriteActressExclude
                      ? zh('已排除收藏女优的作品（点击取消）', 'Works of favorited actresses excluded (click to clear)')
                      : zh('排除收藏女优出演的作品', 'Exclude works featuring favorited actresses')
                  }
                  className={`flex h-[30px] shrink-0 items-center gap-1 whitespace-nowrap rounded border px-2 text-[11px] transition ${
                    favoriteActressExclude
                      ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'border-gray-200 text-gray-600 hover:bg-gray-100 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover'
                  }`}
                >
                  {favoriteActressExclude ? (
                    <BlockRoundedIcon sx={{ fontSize: 14 }} />
                  ) : (
                    <BlockOutlinedIcon sx={{ fontSize: 14 }} />
                  )}
                  {zh('排除女优收藏', 'Exclude favorite actresses')}
                </button>
              ) : null}
            </>
          ) : null}
          <IconButton
          type="button"
          size="small"
          onClick={() => onOpenManager?.()}
          title={zh('管理收藏夹', 'Manage favorites')}
          aria-label={zh('管理收藏夹', 'Manage favorites')}
          sx={{ width: 30, height: 30 }}
        >
          <SettingsOutlinedIcon sx={{ fontSize: 18 }} />
        </IconButton>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto bg-white p-2 dark:bg-ui-surface">
        {error ? (
          <div className="mb-2 rounded border border-red-200 bg-red-50 px-2 py-1.5 text-xs text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
            {String(error)}
          </div>
        ) : null}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(5.75rem,1fr))] gap-2">
          {list.map((group) => {
            const id = Number(group?.id)
            if (!Number.isFinite(id) || id <= 0) return null
            const count = Number(group?.count)
            return (
              <FavoriteGroupTile
                key={id}
                active={selected === id}
                href={buildGroupUrl?.(id)}
                group={group}
                label={group?.name || zh('未命名收藏夹', 'Untitled favorite group')}
                count={Number.isFinite(count) ? count : 0}
                onClick={() => onSelect?.(id)}
                onEdit={() => onOpenManager?.(group)}
                onSyncLtxlib={onSyncGroup ? () => onSyncGroup(group) : null}
                syncingLtxlib={Boolean(syncingKeys[`${syncKeyPrefix}-${id}`])}
              />
            )
          })}
        </div>
        {!loading && !error && list.length === 0 ? (
          <div className="px-3 py-4 text-center text-sm text-gray-500 dark:text-ui-faint">
            {zh('暂无收藏夹', 'No favorites')}
          </div>
        ) : null}
      </div>
    </div>
  )
}

function FavoriteGroupTile({
  active,
  href,
  group = null,
  label,
  count,
  onClick,
  onEdit,
  onSyncLtxlib = null,
  syncingLtxlib = false,
}) {
  return (
    <div
      className={`group relative block aspect-square overflow-hidden rounded-lg border focus:outline-none ${
        active
          ? 'border-blue-300 bg-blue-50 shadow-md dark:border-blue-500 dark:bg-ui-hover'
          : 'border-transparent bg-transparent'
      }`}
    >
      <a
        href={href || '#'}
        onClick={(event) => {
          if (isModifiedClick(event)) return
          event.preventDefault()
          onClick?.()
        }}
        className="relative block h-full focus:outline-none"
      >
        <span
          className="absolute left-2 top-1.5 h-3 w-10 rounded-t-md border border-b-0 border-blue-300 bg-gradient-to-b from-blue-200 to-blue-300 dark:border-blue-500 dark:bg-blue-500 dark:bg-none"
          aria-hidden="true"
        />
        <span
          className="absolute inset-x-1.5 bottom-1.5 top-3.5 rounded-md border border-blue-300 bg-gradient-to-br from-blue-100 via-blue-200 to-blue-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.8),0_6px_10px_rgba(15,23,42,0.11)] dark:border-blue-500 dark:bg-blue-500 dark:bg-none dark:shadow-none"
          aria-hidden="true"
        />
        <span
          className="absolute inset-x-2 bottom-0.5 h-1.5 rounded-b-md bg-blue-300/45 dark:hidden"
          aria-hidden="true"
        />
        <span className="relative flex h-full px-2 pt-5">
          <span className="flex items-start gap-1">
            <FolderRoundedIcon
              sx={{ fontSize: 14 }}
              className="shrink-0 text-ui-primary-hover dark:text-blue-300"
            />
            <span className="min-w-0 flex-1 truncate text-[11px] font-semibold leading-4 text-blue-950 dark:text-ui-text">
              {label}
            </span>
          </span>
        </span>
      </a>
      {Number.isFinite(count) ? (
        <span className="absolute right-1.5 top-1.5 rounded-full border border-blue-200 bg-white/80 px-1.5 text-[10px] leading-4 text-ui-primary-hover shadow-sm dark:border-ui-blue-border dark:bg-ui-surface dark:text-blue-300">
          {count}
        </span>
      ) : null}
      {group && onSyncLtxlib ? (
        <button
          type="button"
          disabled={syncingLtxlib}
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
            onSyncLtxlib()
          }}
          className="absolute bottom-1.5 right-8 inline-flex h-5 items-center justify-center gap-0.5 rounded border border-blue-200 bg-white/85 px-1 text-[9px] font-medium leading-none text-ui-primary-hover shadow-sm backdrop-blur-sm transition-colors hover:bg-blue-50 disabled:cursor-wait disabled:opacity-70 dark:border-ui-blue-border dark:bg-ui-surface dark:text-blue-300 dark:hover:bg-ui-blue-hover"
          title={
            syncingLtxlib
              ? zh('正在同步到 ltxlib…', 'Syncing to ltxlib…')
              : zh('单向同步这个收藏夹到 ltxlib 片单', 'Sync this favorite group to an ltxlib list')
          }
          aria-label={zh(`同步收藏夹 ${label} 到 ltxlib`, `Sync favorite ${label} to ltxlib`)}
        >
          <SyncRoundedIcon
            sx={{ fontSize: 11 }}
            className={syncingLtxlib ? 'animate-spin' : undefined}
          />
          <span className="whitespace-nowrap">同步LTX</span>
        </button>
      ) : null}
      {group ? (
        <button
          type="button"
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
            onEdit?.()
          }}
          className="absolute bottom-1.5 right-1.5 inline-flex h-5 w-5 items-center justify-center rounded border border-blue-200 bg-white/85 text-ui-primary-hover shadow-sm backdrop-blur-sm transition-colors hover:bg-blue-50 dark:border-ui-blue-border dark:bg-ui-surface dark:text-blue-300 dark:hover:bg-ui-blue-hover"
          aria-label={zh(`编辑收藏夹 ${label}`, `Edit favorite ${label}`)}
        >
          <EditRoundedIcon sx={{ fontSize: 14 }} />
        </button>
      ) : null}
    </div>
  )
}