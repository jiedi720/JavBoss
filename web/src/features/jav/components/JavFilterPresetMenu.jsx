import { useEffect, useId, useMemo, useState } from 'react'
import {
  Button,
  IconButton,
  Menu,
  MenuItem,
  Popover,
  TextField,
} from '@mui/material'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import BookmarkBorderRoundedIcon from '@mui/icons-material/BookmarkBorderRounded'
import CheckRoundedIcon from '@mui/icons-material/CheckRounded'
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded'
import MoreHorizRoundedIcon from '@mui/icons-material/MoreHorizRounded'
import { deleteJavFilterPreset, fetchJavFilterPresets, saveJavFilterPreset } from '@/features/jav/api'
import { countPresetConditions, normalizePresetQuery } from '@/features/jav/filterPresets'
import { queryToPresetFilters, resolvePreset } from '@/features/jav/presetReferences'
import JavFilterPresetChips from '@/features/jav/components/JavFilterPresetChips'
import AppModal from '@/shared/ui/AppModal'
import { useStore } from '@/store'
import { getErrorMessage } from '@/utils/errors'
import { zh } from '@/utils/i18n'

const title = zh('常用筛选', 'Quick filters')

const dialogTitles = {
  create: zh('保存筛选条件', 'Save filters'),
  rename: zh('重命名筛选', 'Rename quick filter'),
  overwrite: zh('用当前筛选覆盖', 'Replace with current filters'),
  delete: zh('删除常用筛选', 'Delete quick filter'),
  apply: zh('部分筛选条件已失效', 'Some filters are unavailable'),
}

const dialogActions = {
  create: zh('保存', 'Save'),
  rename: zh('保存', 'Save'),
  overwrite: zh('覆盖', 'Replace'),
  delete: zh('删除', 'Delete'),
  apply: zh('应用剩余条件', 'Apply remaining filters'),
}

function PresetDialog({
  dialog,
  currentCount,
  currentLabels,
  onClose,
  onSubmit,
  onApplyRemaining,
}) {
  const { action, preset } = dialog || {}
  const [name, setName] = useState(preset?.name || '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const editingName = action === 'create' || action === 'rename'
  const displayName = preset?.displayName || preset?.name || ''

  useEffect(() => {
    if (editingName) setName(preset?.name || '')
    else setName('')
    setError('')
    setBusy(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action, preset])

  if (!dialog) return null

  const submit = async (event) => {
    event?.preventDefault?.()
    if (busy) return
    if (action === 'apply') {
      onApplyRemaining?.(preset.query)
      return
    }
    setBusy(true)
    setError('')
    try {
      await onSubmit(editingName ? name.trim() : undefined)
    } catch (err) {
      setError(getErrorMessage(err) || zh('操作失败', 'Operation failed'))
      setBusy(false)
    }
  }

  const labels =
    action === 'create' || action === 'overwrite'
      ? currentLabels || []
      : action === 'apply'
        ? preset?.labels || []
        : []

  return (
    <AppModal
      contentComponent="form"
      contentProps={{ onSubmit: submit }}
      ariaLabel={dialogTitles[action]}
      closeDisabled={busy}
      onClose={onClose}
      contentClassName="flex max-h-[85dvh] w-[26rem] max-w-[calc(100vw-2rem)] flex-col gap-4 overflow-auto rounded-2xl bg-white p-5 text-sm text-slate-800 shadow-xl dark:bg-ui-surface dark:text-ui-primary"
    >
      <h2 className="text-base font-semibold">{dialogTitles[action]}</h2>
      {editingName ? (
        <TextField
          size="small"
          label={zh('名称（选填）', 'Name (optional)')}
          helperText={zh('留空时只显示筛选条件。', 'Leave blank to show only the filters.')}
          value={name}
          disabled={busy}
          onChange={(event) => setName(event.target.value)}
        />
      ) : (
        <p className="break-words">
          {action === 'delete'
            ? zh(
                `确定删除「${displayName}」？当前筛选不会改变。`,
                `Delete “${displayName}”? Your current filters will stay in place.`
              )
            : action === 'overwrite'
              ? zh(
                  `确定将「${displayName}」替换为以下条件？`,
                  `Replace “${displayName}” with these filters?`
                )
              : zh(
                  `「${displayName}」中的以下条件已失效。本次将忽略这些条件，常用筛选保持不变。`,
                  `The following filters in “${displayName}” will be skipped this time. The quick filter will stay unchanged.`
                )}
        </p>
      )}
      {action === 'apply' ? (
        <p className="text-amber-700 dark:text-amber-300">{preset?.missing?.join(' · ')}</p>
      ) : null}
      {action !== 'delete' && action !== 'rename' ? (
        <JavFilterPresetChips labels={labels} />
      ) : null}
      {action === 'create' || action === 'overwrite' ? (
        <p className="text-xs text-slate-500 dark:text-ui-secondary">
          {zh(`当前共 ${currentCount} 项筛选条件`, `Current filters: ${currentCount}`)}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button color="inherit" disabled={busy} onClick={onClose}>
          {zh('取消', 'Cancel')}
        </Button>
        <Button
          variant="contained"
          disableElevation
          type="submit"
          color={action === 'delete' ? 'error' : 'primary'}
          disabled={busy || ((action === 'create' || action === 'overwrite') && currentCount === 0)}
        >
          {dialogActions[action]}
        </Button>
      </div>
    </AppModal>
  )
}

export default function JavFilterPresetMenu({ currentQuery = null, getCurrentQuery, onApply }) {
  const config = useStore((state) => state.config)
  const [anchor, setAnchor] = useState(null)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [menu, setMenu] = useState(null)
  const [dialog, setDialog] = useState(null)
  const id = useId()

  const rawCurrent = getCurrentQuery ? getCurrentQuery() : currentQuery
  const current = useMemo(() => normalizePresetQuery(rawCurrent || {}), [rawCurrent])
  const currentCount = useMemo(() => countPresetConditions(current), [current])
  const currentKey = useMemo(() => JSON.stringify(current), [current])

  useEffect(() => {
    if (!anchor) return undefined
    const controller = new AbortController()
    setError('')
    fetchJavFilterPresets(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setData(result)
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(getErrorMessage(err) || zh('加载常用筛选失败', 'Failed to load quick filters'))
      })
    return () => {
      controller.abort()
    }
  }, [anchor, reload])

  const refresh = () => {
    setData(null)
    setError('')
    setReload((value) => value + 1)
  }

  const currentLabels = useMemo(() => {
    if (!data) return []
    return resolvePreset({ filters: queryToPresetFilters(current) }, data, config).labels
  }, [data, config, current])

  const rows = useMemo(() => {
    if (!data) return []
    return (data.items || []).map((preset) => {
      const info = resolvePreset(preset, data, config)
      const active = !info.missing.length && JSON.stringify(info.query) === currentKey
      const summary = info.labels.join(' · ')
      const displayName = preset.name || summary || zh(`未命名筛选 #${preset.id}`, `Unnamed filter #${preset.id}`)
      return { preset, ...info, active, summary, displayName }
    })
  }, [data, config, currentKey])

  const openDialog = (action, row) => {
    setMenu(null)
    setDialog({ action, preset: row })
  }

  const applyRow = (row) => {
    setAnchor(null)
    if (row.missing.length) {
      setDialog({ action: 'apply', preset: row })
      return
    }
    onApply?.({ query: row.query })
  }

  const submitDialog = async (dialogState, name) => {
    const { action, preset } = dialogState
    if (action === 'create') {
      await saveJavFilterPreset(0, { ...(name ? { name } : {}), filters: queryToPresetFilters(current) })
    } else if (action === 'rename') {
      await saveJavFilterPreset(preset.preset.id, { name: name || '' })
    } else if (action === 'overwrite') {
      await saveJavFilterPreset(preset.preset.id, { filters: queryToPresetFilters(current) })
    } else if (action === 'delete') {
      await deleteJavFilterPreset(preset.preset.id)
    }
    setDialog(null)
    refresh()
  }

  return (
    <>
      <button
        type="button"
        title={title}
        aria-label={title}
        aria-haspopup="dialog"
        aria-expanded={Boolean(anchor)}
        aria-controls={anchor ? id : undefined}
        className="inline-flex h-8 shrink-0 items-center rounded-lg px-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-600 aria-expanded:text-blue-600 dark:text-ui-secondary dark:hover:bg-ui-hover dark:hover:text-blue-300"
        onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}
      >
        <BookmarkBorderRoundedIcon fontSize="small" />
        <ExpandMoreRoundedIcon sx={{ fontSize: 16 }} />
      </button>
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        disableScrollLock
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        transformOrigin={{ vertical: 'top', horizontal: 'center' }}
        slotProps={{
          paper: {
            id,
            role: 'dialog',
            'aria-label': title,
            sx: {
              width: '24rem',
              maxWidth: 'calc(100vw - 24px)',
              mt: 1,
              borderRadius: 3,
              border: '1px solid',
              borderColor: 'divider',
            },
          },
        }}
      >
        {anchor ? (
          <div className="flex max-h-[75dvh] flex-col text-sm">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2 dark:border-ui-border">
              <h2 className="font-semibold">{title}</h2>
              <Button
                size="small"
                startIcon={<AddRoundedIcon />}
                disabled={currentCount === 0}
                onClick={() =>
                  openDialog('create', { preset: null, labels: [], missing: [], currentLabels: [] })
                }
              >
                {zh('保存当前', 'Save current')}
              </Button>
            </div>
            {error ? (
              <div role="alert" className="px-4 py-3 text-sm text-rose-600">
                {error}{' '}
                <Button size="small" onClick={refresh}>
                  {zh('重试', 'Retry')}
                </Button>
              </div>
            ) : !data ? (
              <p className="p-5 text-center text-xs text-slate-500 dark:text-ui-secondary">
                {zh('加载中…', 'Loading…')}
              </p>
            ) : !rows.length ? (
              <p className="p-5 text-center text-xs text-slate-500 dark:text-ui-secondary">
                {zh('点击 保存当前 将当前筛选条件保存为常用筛选。', 'Click “Save current” to save the current filters as a quick filter.')}
              </p>
            ) : (
              <ul className="min-h-0 overflow-y-auto p-1.5">
                {rows.map((row) => {
                  const { preset, labels, missing, active, summary, displayName } = row
                  const warning = missing.length
                    ? zh(`已失效: ${missing.join('、')}`, `Unavailable: ${missing.join(', ')}`)
                    : ''
                  return (
                    <li
                      key={preset.id}
                      className={`flex items-center rounded-lg pr-1 hover:bg-slate-100 dark:hover:bg-ui-hover ${active ? 'bg-blue-50 dark:bg-ui-blue-surface' : ''}`}
                    >
                      <button
                        type="button"
                        title={[displayName, summary, warning].filter(Boolean).join('\n')}
                        className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs"
                        onClick={() => applyRow(row)}
                      >
                        <span className="min-w-0 flex-1 space-y-1.5">
                          <span className="block truncate font-semibold">{displayName}</span>
                          <JavFilterPresetChips labels={labels} active={active} />
                          {warning ? (
                            <span className="block truncate text-[11px] text-amber-700 dark:text-amber-300">
                              {warning}
                            </span>
                          ) : null}
                        </span>
                        {active ? <CheckRoundedIcon sx={{ fontSize: 16 }} color="primary" /> : null}
                      </button>
                      <IconButton
                        size="small"
                        aria-label={zh(`管理筛选 ${displayName}`, `Manage filter ${displayName}`)}
                        aria-haspopup="menu"
                        onClick={(event) => setMenu({ anchor: event.currentTarget, row })}
                      >
                        <MoreHorizRoundedIcon fontSize="small" />
                      </IconButton>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        ) : null}
      </Popover>
      <Menu
        slotProps={{ list: { dense: true, sx: { '& .MuiMenuItem-root': { fontSize: 12 } } } }}
        open={Boolean(menu)}
        anchorEl={menu?.anchor}
        onClose={() => setMenu(null)}
        disableScrollLock
      >
        <MenuItem onClick={() => openDialog('rename', menu.row)}>
          {zh('重命名', 'Rename')}
        </MenuItem>
        <MenuItem disabled={currentCount === 0} onClick={() => openDialog('overwrite', menu.row)}>
          {zh('用当前筛选覆盖', 'Replace with current filters')}
        </MenuItem>
        <MenuItem sx={{ color: 'error.main' }} onClick={() => openDialog('delete', menu.row)}>
          {zh('删除', 'Delete')}
        </MenuItem>
      </Menu>
      {dialog ? (
        <PresetDialog
          dialog={dialog}
          currentCount={currentCount}
          currentLabels={currentLabels}
          onClose={() => setDialog(null)}
          onSubmit={(name) => submitDialog(dialog, name)}
          onApplyRemaining={(query) => {
            setDialog(null)
            onApply?.({ query })
          }}
        />
      ) : null}
    </>
  )
}
