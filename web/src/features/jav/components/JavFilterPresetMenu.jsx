import { useEffect, useId, useMemo, useState } from 'react'
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Menu,
  MenuItem,
  Popover,
} from '@mui/material'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import BookmarkBorderRoundedIcon from '@mui/icons-material/BookmarkBorderRounded'
import CheckRoundedIcon from '@mui/icons-material/CheckRounded'
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded'
import MoreHorizRoundedIcon from '@mui/icons-material/MoreHorizRounded'
import { deleteJavFilterPreset, fetchJavFilterPresets, saveJavFilterPreset } from '@/features/jav/api'
import { countPresetConditions, normalizePresetQuery } from '@/features/jav/filterPresets'
import { queryToPresetFilters, resolvePreset } from '@/features/jav/presetReferences'
import { useStore } from '@/store'
import { getErrorMessage } from '@/utils/errors'
import { zh } from '@/utils/i18n'

const title = zh('常用筛选', 'Quick filters')

function PresetChips({ labels }) {
  if (!labels.length) return null
  const shown = labels.slice(0, 6)
  const rest = labels.length - shown.length
  return (
    <span className="flex flex-wrap gap-1">
      {shown.map((label, index) => (
        <span
          key={index}
          title={label}
          className="max-w-full truncate rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium leading-4 text-slate-700 dark:border-ui-border dark:bg-ui-muted dark:text-slate-200"
        >
          {label}
        </span>
      ))}
      {rest > 0 ? (
        <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium leading-4 text-slate-500 dark:border-ui-border dark:bg-ui-muted dark:text-ui-secondary">
          +{rest}
        </span>
      ) : null}
    </span>
  )
}

function PresetDialog({ dialog, currentCount, onClose, onSubmit, onApplyRemaining }) {
  const { action, preset } = dialog || {}
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (action === 'rename') setName(preset?.name || '')
    else setName('')
    setError('')
    setBusy(false)
  }, [action, preset])

  if (!dialog) return null

  const submitName = async () => {
    const clean = name.replace(/\s+/g, ' ').trim()
    if (!clean) {
      setError(zh('请填写名称。', 'Enter a name.'))
      return
    }
    setBusy(true)
    try {
      await onSubmit(clean)
    } catch (err) {
      setError(getErrorMessage(err) || zh('保存失败', 'Save failed'))
      setBusy(false)
    }
  }

  const submitConfirm = async () => {
    setBusy(true)
    try {
      if (action === 'apply') {
        onApplyRemaining?.(preset.query)
        onClose?.()
        return
      }
      await onSubmit()
    } catch (err) {
      setError(getErrorMessage(err) || zh('操作失败', 'Operation failed'))
      setBusy(false)
    }
  }

  let dialogTitle = ''
  let body = null
  let confirmLabel = zh('确定', 'OK')
  let confirmDisabled = busy
  let handleConfirm = submitConfirm

  if (action === 'create') {
    dialogTitle = zh('保存当前筛选', 'Save current filters')
    body = (
      <>
        <p className="mb-3 text-xs text-slate-500 dark:text-ui-secondary">
          {zh(`将保存当前 ${currentCount} 项筛选条件。`, `Saves the current ${currentCount} filters.`)}
        </p>
        <input
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              submitName()
            }
          }}
          maxLength={40}
          placeholder={zh('筛选名称', 'Filter name')}
          aria-label={zh('筛选名称', 'Filter name')}
          className="form-field w-full rounded border border-slate-200 px-2.5 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 dark:border-ui-border dark:bg-ui-surface dark:text-ui-text"
        />
        {error ? <div className="mt-2 text-xs text-rose-600">{error}</div> : null}
      </>
    )
    confirmLabel = zh('保存', 'Save')
    confirmDisabled = busy || currentCount === 0
    handleConfirm = submitName
  } else if (action === 'rename') {
    dialogTitle = zh('重命名', 'Rename')
    body = (
      <>
        <input
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              submitName()
            }
          }}
          maxLength={40}
          aria-label={zh('筛选名称', 'Filter name')}
          className="form-field w-full rounded border border-slate-200 px-2.5 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 dark:border-ui-border dark:bg-ui-surface dark:text-ui-text"
        />
        {error ? <div className="mt-2 text-xs text-rose-600">{error}</div> : null}
      </>
    )
    confirmLabel = zh('保存', 'Save')
    handleConfirm = submitName
  } else if (action === 'overwrite') {
    dialogTitle = zh('用当前筛选覆盖', 'Replace with current filters')
    body = (
      <p className="text-sm text-slate-600 dark:text-ui-secondary">
        {zh(`确定用当前 ${currentCount} 项筛选条件覆盖「${preset?.name}」吗？`, `Replace “${preset?.name}” with the current ${currentCount} filters?`)}
        {error ? <span className="mt-2 block text-xs text-rose-600">{error}</span> : null}
      </p>
    )
    confirmLabel = zh('覆盖', 'Replace')
    confirmDisabled = busy || currentCount === 0
  } else if (action === 'delete') {
    dialogTitle = zh('删除常用筛选', 'Delete quick filter')
    body = (
      <p className="text-sm text-slate-600 dark:text-ui-secondary">
        {zh(`确定删除「${preset?.name}」吗？`, `Delete “${preset?.name}”?`)}
      </p>
    )
    confirmLabel = zh('删除', 'Delete')
  } else if (action === 'apply') {
    dialogTitle = zh('部分筛选条件已失效', 'Some filters are unavailable')
    body = (
      <>
        <p className="mb-2 text-sm text-slate-600 dark:text-ui-secondary">
          {zh('以下条件已失效：', 'These filters are no longer available:')}
        </p>
        <ul className="mb-3 list-disc space-y-1 pl-5 text-sm text-amber-700 dark:text-amber-300">
          {(preset?.missing || []).map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
        <p className="text-xs text-slate-500 dark:text-ui-secondary">
          {zh('可以忽略这些条件，继续应用剩余的筛选条件。', 'You can skip these and apply the remaining filters.')}
        </p>
      </>
    )
    confirmLabel = zh('继续应用剩余条件', 'Apply remaining filters')
  }

  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ fontSize: 16, fontWeight: 600, pb: 1 }}>{dialogTitle}</DialogTitle>
      <DialogContent sx={{ pt: '6px !important' }}>{body}</DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} size="small" disabled={busy}>
          {zh('取消', 'Cancel')}
        </Button>
        <Button
          variant="contained"
          size="small"
          disabled={confirmDisabled}
          color={action === 'delete' ? 'error' : 'primary'}
          onClick={handleConfirm}
        >
          {confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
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

  const rows = useMemo(() => {
    if (!data) return []
    return (data.items || []).map((preset) => {
      const info = resolvePreset(preset, data, config)
      const active = !info.missing.length && JSON.stringify(info.query) === currentKey
      return { preset, ...info, active }
    })
  }, [data, config, currentKey])

  const openDialog = (action, preset) => {
    setMenu(null)
    setDialog({ action, preset })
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
      await saveJavFilterPreset(0, { name, filters: queryToPresetFilters(current) })
    } else if (action === 'rename') {
      await saveJavFilterPreset(preset.id, { name })
    } else if (action === 'overwrite') {
      await saveJavFilterPreset(preset.id, { filters: queryToPresetFilters(current) })
    } else if (action === 'delete') {
      await deleteJavFilterPreset(preset.id)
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
        className="inline-flex h-8 shrink-0 items-center gap-0.5 rounded-lg px-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-600 aria-expanded:text-blue-600 dark:text-ui-secondary dark:hover:bg-ui-hover dark:hover:text-blue-300"
        onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}
      >
        <BookmarkBorderRoundedIcon fontSize="small" />
        <ExpandMoreRoundedIcon sx={{ fontSize: 16 }} />
      </button>
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { width: 420, maxWidth: 'calc(100vw - 24px)', mt: 0.5 } } }}
      >
        <div id={id} className="flex max-h-[75dvh] flex-col text-sm">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2 dark:border-ui-border">
            <h2 className="font-semibold">{title}</h2>
            <Button
              size="small"
              startIcon={<AddRoundedIcon />}
              disabled={currentCount === 0}
              onClick={() => openDialog('create')}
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
              {zh('点击「保存当前」将当前筛选条件保存为常用筛选。', 'Click “Save current” to save the current filters as a quick filter.')}
            </p>
          ) : (
            <ul className="min-h-0 overflow-y-auto p-1.5">
              {rows.map(({ preset, labels, missing, active }) => {
                const warning = missing.length
                  ? zh(`已失效: ${missing.join('、')}`, `Unavailable: ${missing.join(', ')}`)
                  : ''
                const summary = labels.join(' · ')
                return (
                  <li
                    key={preset.id}
                    className={`flex items-center rounded-lg pr-1 hover:bg-slate-100 dark:hover:bg-ui-hover ${active ? 'bg-blue-50 dark:bg-ui-blue-surface' : ''}`}
                  >
                    <button
                      type="button"
                      title={[preset.name, summary, warning].filter(Boolean).join('\n')}
                      className="flex min-w-0 flex-1 items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs"
                      onClick={() => applyRow({ preset, labels, missing, query: resolvePreset(preset, data, config).query, active })}
                    >
                      <span className="min-w-0 flex-1 space-y-1.5">
                        <span className="block truncate font-semibold">{preset.name}</span>
                        <PresetChips labels={labels} />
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
                      aria-label={zh(`管理筛选 ${preset.name}`, `Manage filter ${preset.name}`)}
                      aria-haspopup="menu"
                      onClick={(event) => setMenu({ anchor: event.currentTarget, preset })}
                    >
                      <MoreHorizRoundedIcon fontSize="small" />
                    </IconButton>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </Popover>
      <Menu
        slotProps={{ list: { dense: true, sx: { '& .MuiMenuItem-root': { fontSize: 12 } } } }}
        open={Boolean(menu)}
        anchorEl={menu?.anchor}
        onClose={() => setMenu(null)}
        disableScrollLock
      >
        <MenuItem onClick={() => openDialog('rename', menu.preset)}>
          {zh('重命名', 'Rename')}
        </MenuItem>
        <MenuItem disabled={currentCount === 0} onClick={() => openDialog('overwrite', menu.preset)}>
          {zh('用当前筛选覆盖', 'Replace with current filters')}
        </MenuItem>
        <MenuItem sx={{ color: 'error.main' }} onClick={() => openDialog('delete', menu.preset)}>
          {zh('删除', 'Delete')}
        </MenuItem>
      </Menu>
      {dialog ? (
        <PresetDialog
          dialog={dialog}
          currentCount={currentCount}
          onClose={() => setDialog(null)}
          onSubmit={(name) => submitDialog(dialog, name)}
          onApplyRemaining={(query) => onApply?.({ query })}
        />
      ) : null}
    </>
  )
}
