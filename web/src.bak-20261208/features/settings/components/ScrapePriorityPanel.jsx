import { useCallback, useEffect, useState } from 'react'
import {
  fetchConfig,
  updateConfig,
  testJavDBCookie,
  listScrapePrioritySnapshots,
  createScrapePrioritySnapshot,
  restoreScrapePrioritySnapshot,
  deleteScrapePrioritySnapshot,
} from '@/features/settings/api'
import { zh } from '@/utils/i18n'
import { getErrorMessage } from '@/utils/errors'

const CATEGORIES = [
  { key: 'censored', label: ['有码', 'Censored'] },
  { key: 'uncensored', label: ['无码', 'Uncensored'] },
  { key: 'amateur', label: ['素人', 'Amateur'] },
  { key: 'fc2', label: ['FC2', 'FC2'] },
]

const SOURCE_NAMES = {
  dmm: 'DMM',
  mgstage: 'Mgstage',
  javlibrary: 'JavLibrary',
  avbase: 'AvBase',
  avwiki: 'AV Wiki',
  avdanyuwiki: 'avdanyuwiki',
  hbox_jp: 'Hbox JP',
  javdb: 'JavDB',
  javbus: 'JavBus',
  jav321: 'Jav321',
  avmoo: 'Avmoo',
  mmtv: 'MMTV',
  airav_io: 'AirAV',
  freejavbt: 'FreeJavBT',
  miss_av: 'MissAV',
  carib: 'Caribbeancom',
  faleno: 'FALENO',
  '1pondo': '1Pondo',
  '10musume': '10Musume',
  avsox: 'Avsox',
  fc2: 'FC2',
  jphoo: 'JPHoo',
  fc2_hub: 'FC2 Hub',
}

const LIVE_SOURCES = new Set([
  'dmm',
  'jav321',
  'mgstage',
  'javdb',
  'javbus',
  'avmoo',
  'avsox',
  'freejavbt',
  'carib',
  '1pondo',
  '10musume',
  'faleno',
  // Cast-only source: used for actress names, not for work metadata.
  'avwiki',
  'avbase',
  'jphoo',
])
const configKey = (category) => `jav_scrape_priority_${category}`

export default function ScrapePriorityPanel() {
  const [lists, setLists] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  // drag holds the row currently being dragged: { category, index }
  const [drag, setDrag] = useState(null)
  // 顺序快照：保存当前四类顺序，随时恢复
  const [snapshotsOpen, setSnapshotsOpen] = useState(false)
  const [snapshots, setSnapshots] = useState([])
  const [snapshotsBusy, setSnapshotsBusy] = useState(false)
  const [snapshotName, setSnapshotName] = useState('')
  const [snapshotError, setSnapshotError] = useState('')
  const [snapshotActionId, setSnapshotActionId] = useState(null)

  const loadLists = useCallback(async () => {
    const cfg = await fetchConfig()
    setLists(
      Object.fromEntries(
        CATEGORIES.map((c) => [
          c.key,
          String(cfg[configKey(c.key)] || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        ])
      )
    )
  }, [])

  useEffect(() => {
    let cancelled = false
    loadLists()
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [loadLists])

  const openSnapshots = async () => {
    setSnapshotsOpen(true)
    setSnapshotError('')
    setSnapshotsBusy(true)
    try {
      const rows = await listScrapePrioritySnapshots()
      setSnapshots(Array.isArray(rows) ? rows : [])
    } catch (err) {
      setSnapshotError(getErrorMessage(err))
    } finally {
      setSnapshotsBusy(false)
    }
  }

  const moveTo = (category, from, to) => {
    if (from === to) return
    setLists((prev) => {
      const list = [...(prev[category] || [])]
      if (from < 0 || from >= list.length || to < 0 || to >= list.length) return prev
      const [item] = list.splice(from, 1)
      list.splice(to, 0, item)
      return { ...prev, [category]: list }
    })
    setSaved(false)
  }

  const handleDragStart = (category, index) => (event) => {
    setDrag({ category, index })
    event.dataTransfer.effectAllowed = 'move'
    // Firefox needs some payload for a drag to start.
    event.dataTransfer.setData('text/plain', String(index))
  }

  // Reorder while hovering so the row follows the pointer instead of only
  // jumping on drop.
  const handleDragEnter = (category, index) => () => {
    if (!drag || drag.category !== category || drag.index === index) return
    moveTo(category, drag.index, index)
    setDrag({ category, index })
  }

  const handleDragOver = (category) => (event) => {
    if (!drag || drag.category !== category) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
  }

  const handleDrop = (event) => {
    event.preventDefault()
    setDrag(null)
  }

  const save = async () => {
    if (!lists || saving) return
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      const payload = Object.fromEntries(
        CATEGORIES.map((c) => [configKey(c.key), lists[c.key].join(',')])
      )
      await updateConfig(payload)
      setSaved(true)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-ui-border dark:bg-ui-surface">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="text-[13px] font-semibold text-zinc-800 dark:text-ui-text">
            {zh('刮削源优先级', 'Scrape Source Priority')}
          </h4>
          <p className="mt-1 text-xs leading-5 text-zinc-500 dark:text-ui-faint">
            {zh(
              '按番号类型从上到下依次尝试：上一个源缺哪项才往下找，凑齐就停。拖动可调整顺序。',
              'Sources are tried top to bottom per code type; a source is only asked for the fields still missing. Drag to reorder.'
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={openSnapshots}
            className="rounded-lg border border-zinc-200 px-3 py-1.5 text-xs text-zinc-700 transition hover:bg-zinc-50 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover"
          >
            {zh('顺序快照', 'Priority snapshots')}
          </button>
          <button
            type="button"
            onClick={save}
            disabled={loading || saving || !lists}
            className="rounded-lg bg-ui-primary px-3 py-1.5 text-xs font-medium text-white transition hover:bg-ui-primary-hover disabled:opacity-60"
          >
            {saving ? zh('保存中…', 'Saving...') : zh('保存顺序', 'Save order')}
          </button>
        </div>
      </div>

      {loading && (
        <p className="mt-4 text-sm text-zinc-500 dark:text-ui-faint">
          {zh('加载中…', 'Loading...')}
        </p>
      )}
      {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
      {saved && <p className="mt-3 text-sm text-emerald-600">{zh('已保存', 'Saved')}</p>}

      {lists && (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {CATEGORIES.map((c) => (
            <div
              key={c.key}
              className="rounded-xl border border-zinc-200 p-3 dark:border-ui-border"
            >
              <div className="mb-2 text-xs font-semibold text-zinc-700 dark:text-ui-secondary">
                {zh(c.label[0], c.label[1])}
              </div>
              <div className="space-y-1">
                {(lists[c.key] || []).map((source, index) => {
                  const live = LIVE_SOURCES.has(source)
                  const dragging = drag?.category === c.key && drag?.index === index
                  return (
                    <div
                      key={source}
                      draggable
                      onDragStart={handleDragStart(c.key, index)}
                      onDragEnter={handleDragEnter(c.key, index)}
                      onDragOver={handleDragOver(c.key)}
                      onDrop={handleDrop}
                      onDragEnd={() => setDrag(null)}
                      className={`flex cursor-grab select-none items-center gap-2 rounded-lg bg-zinc-50 px-2 py-1 transition active:cursor-grabbing dark:bg-ui-surface/50 ${
                        dragging
                          ? 'opacity-50 ring-2 ring-ui-primary/40'
                          : 'hover:bg-zinc-100 dark:hover:bg-ui-border/60'
                      }`}
                    >
                      <span className="w-4 text-right text-[11px] text-zinc-400">
                        {index + 1}
                      </span>
                      <span className="flex-1 text-xs text-zinc-700 dark:text-ui-text">
                        {SOURCE_NAMES[source] || source}
                      </span>
                      <span
                        className={`text-[10px] ${live ? 'text-emerald-600' : 'text-zinc-400'}`}
                      >
                        {live ? zh('已接入', 'Active') : zh('预留', 'Planned')}
                      </span>
                      <span
                        className="text-[13px] leading-none text-zinc-300 dark:text-ui-faint"
                        aria-hidden="true"
                      >
                        ⠿
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      )}
      {snapshotsOpen && (
        <div className="fixed inset-0 z-[1400] flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl dark:bg-ui-surface">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-zinc-800 dark:text-ui-text">
                  {zh('刮削顺序快照', 'Priority snapshots')}
                </h4>
                <p className="mt-1 text-xs leading-5 text-zinc-500 dark:text-ui-faint">
                  {zh(
                    '保存当前四类作品的源顺序；以后顺序被改乱，可以一键恢复到这里。',
                    'Save the current order of all four categories and restore it later.'
                  )}
                </p>
              </div>
              <button
                type="button"
                aria-label={zh('关闭', 'Close')}
                onClick={() => setSnapshotsOpen(false)}
                className="rounded px-2 text-lg leading-none text-zinc-400 hover:text-zinc-600 dark:text-ui-faint"
              >
                ×
              </button>
            </div>

            <div className="mt-3 flex gap-2">
              <input
                value={snapshotName}
                onChange={(event) => setSnapshotName(event.target.value)}
                placeholder={zh('快照名称（可留空自动命名）', 'Snapshot name (optional)')}
                className="flex-1 rounded-lg border border-zinc-200 px-2 py-1.5 text-xs text-zinc-700 dark:border-ui-border dark:bg-ui-surface dark:text-ui-text"
              />
              <button
                type="button"
                disabled={snapshotsBusy}
                onClick={async () => {
                  setSnapshotsBusy(true)
                  setSnapshotError('')
                  try {
                    await createScrapePrioritySnapshot(snapshotName)
                    setSnapshotName('')
                    const rows = await listScrapePrioritySnapshots()
                    setSnapshots(Array.isArray(rows) ? rows : [])
                  } catch (err) {
                    setSnapshotError(getErrorMessage(err))
                  } finally {
                    setSnapshotsBusy(false)
                  }
                }}
                className="rounded-lg bg-ui-primary px-3 py-1.5 text-xs font-medium text-white disabled:opacity-60"
              >
                {zh('保存快照', 'Save')}
              </button>
            </div>

            <div className="mt-3 max-h-[45vh] space-y-2 overflow-y-auto">
              {snapshotsBusy && snapshots.length === 0 ? (
                <p className="text-xs text-zinc-400 dark:text-ui-faint">{zh('加载中…', 'Loading...')}</p>
              ) : snapshots.length === 0 ? (
                <p className="text-xs text-zinc-400 dark:text-ui-faint">{zh('还没有快照', 'No snapshots yet')}</p>
              ) : (
                snapshots.map((snap) => (
                  <div
                    key={snap.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 px-3 py-2 dark:border-ui-border"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs text-zinc-700 dark:text-ui-secondary">{snap.name}</div>
                      <div className="text-[11px] text-zinc-400 dark:text-ui-faint">
                        {String(snap.created_at || '').replace('T', ' ').slice(0, 19)}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        disabled={snapshotActionId !== null}
                        onClick={async () => {
                          setSnapshotActionId(snap.id)
                          setSnapshotError('')
                          try {
                            await restoreScrapePrioritySnapshot(snap.id)
                            await loadLists()
                            setSaved(true)
                            setSnapshotsOpen(false)
                          } catch (err) {
                            setSnapshotError(getErrorMessage(err))
                          } finally {
                            setSnapshotActionId(null)
                          }
                        }}
                        className="rounded border border-ui-primary px-2 py-1 text-[11px] text-ui-primary disabled:opacity-60"
                      >
                        {snapshotActionId === snap.id ? zh('恢复中…', 'Restoring...') : zh('恢复', 'Restore')}
                      </button>
                      <button
                        type="button"
                        disabled={snapshotActionId !== null}
                        onClick={async () => {
                          setSnapshotActionId(snap.id)
                          setSnapshotError('')
                          try {
                            await deleteScrapePrioritySnapshot(snap.id)
                            setSnapshots((prev) => prev.filter((row) => row.id !== snap.id))
                          } catch (err) {
                            setSnapshotError(getErrorMessage(err))
                          } finally {
                            setSnapshotActionId(null)
                          }
                        }}
                        className="rounded px-1 text-[11px] text-red-600 disabled:opacity-60"
                      >
                        {zh('删除', 'Delete')}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
            {snapshotError && (
              <p className="mt-2 text-xs text-red-600 dark:text-red-400">{snapshotError}</p>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
