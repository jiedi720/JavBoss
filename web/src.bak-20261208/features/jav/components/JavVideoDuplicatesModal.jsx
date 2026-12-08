import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, CircularProgress } from '@mui/material'
import { apiFetch, apiError } from '@/api/client'
import AppModal from '@/shared/ui/AppModal'
import { zh } from '@/utils/i18n'
import { getErrorMessage } from '@/utils/errors'
import { formatBytes } from '@/utils/display'

function formatRuntime(seconds) {
  const total = Number(seconds) || 0
  if (total <= 0) return ''
  const hours = Math.floor(total / 3600)
  const minutes = Math.round((total % 3600) / 60)
  return hours ? `${hours}h${String(minutes).padStart(2, '0')}m` : `${minutes}m`
}

function formatClock(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  const pad = (value) => String(value).padStart(2, '0')
  return hours ? `${hours}:${pad(minutes)}:${pad(secs)}` : `${minutes}:${pad(secs)}`
}

function shortPath(path) {
  return String(path || '').replace(/^\/mnt\/@remote\/webdav\/[^/]+\//, '(webdav) ')
}

// Lists works that have more than one video file in a 番号 / 文件 1 / 文件 2
// table, with each file's size, so a redundant copy can be deleted.
export default function JavVideoDuplicatesModal({ open, onClose, onShowDuplicateTag }) {
  const [groups, setGroups] = useState(null)
  const [stale, setStale] = useState(0)
  const [loading, setLoading] = useState(false)
  const [busyId, setBusyId] = useState(null)
  const [player, setPlayer] = useState(null)
  const [activeVideoID, setActiveVideoID] = useState(null)
  const [hoverTime, setHoverTime] = useState(null)
  const [tagging, setTagging] = useState(false)
  const [tagMessage, setTagMessage] = useState('')
  const listRef = useRef(null)
  const savedScroll = useRef(0)
  const [playError, setPlayError] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiFetch('/jav/video-duplicates')
      if (!res.ok) throw await apiError(res)
      const data = await res.json()
      setGroups(Array.isArray(data?.groups) ? data.groups : [])
      setStale(Number(data?.stale) || 0)
    } catch (err) {
      setError(getErrorMessage(err))
      setGroups([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (open) {
      void load()
      return
    }
    // Closing the popup must not keep the player around: the next open has to
    // start from the duplicate list again.
    setPlayer(null)
    setPlayError('')
    setHoverTime(null)
  }, [open, load])

  // Tries the chosen file first, then its other copies: several library rows
  // still point at paths that no longer exist on disk.
  const tagDuplicates = async () => {
    setTagging(true)
    setTagMessage('')
    try {
      const res = await apiFetch('/jav/video-duplicates/tag', {
        method: 'POST',
        body: JSON.stringify({ name: '重复' }),
      })
      if (!res.ok) throw await apiError(res)
      const data = await res.json()
      setTagMessage(
        data.tagged
          ? zh(`已为 ${data.tagged} 部作品加上标签「${data.tag_name}」`, `Tagged ${data.tagged} works with "${data.tag_name}"`)
          : zh('没有需要标记的作品', 'Nothing to tag')
      )
    } catch (err) {
      setTagMessage(getErrorMessage(err))
    } finally {
      setTagging(false)
    }
  }

  const play = async (file, group, { fromPlayer = false } = {}) => {
    setPlayError('')
    // Coming back from the player must land on the same row.
    if (!fromPlayer) {
      savedScroll.current = listRef.current?.scrollTop || 0
    }
    setActiveVideoID(file.video_id)
    setPlayer({ file, src: '', group })
    const candidates = fromPlayer
      ? [file]
      : [file, ...((group?.files || []).filter((item) => item.video_id !== file.video_id))]
    let lastError = ''
    for (const candidate of candidates) {
      for (const url of [
        `/videos/${candidate.video_id}/streams?location_id=${candidate.location_id}`,
        `/videos/${candidate.video_id}/streams`,
      ]) {
        try {
          const res = await apiFetch(url)
          if (!res.ok) {
            lastError = getErrorMessage(await apiError(res))
            continue
          }
          const data = await res.json()
          const sources = Array.isArray(data?.sources) ? data.sources : []
          const chosen = sources.find((item) => item?.kind === 'direct') || sources[0]
          const src = chosen?.src || ''
          if (!src) {
            lastError = zh('没有可播放的流', 'No playable stream')
            continue
          }
          setPlayer({ file: candidate, src, group })
          return
        } catch (err) {
          lastError = getErrorMessage(err)
        }
      }
    }
    setPlayError(lastError || zh('这个文件无法播放', 'This file cannot be played'))
  }

  useEffect(() => {
    if (player || !listRef.current) return
    const node = listRef.current
    requestAnimationFrame(() => {
      node.scrollTop = savedScroll.current
    })
  }, [player])

  const deleteFromPlayer = async (file) => {
    const group = player?.group
    if (!group) return
    const ok = window.confirm(zh(`确认删除这个文件？\n${file.path}`, `Delete this file?\n${file.path}`))
    if (!ok) return
    setBusyId(file.video_id)
    setPlayError('')
    try {
      const res = await apiFetch('/jav/video-duplicates/delete', {
        method: 'POST',
        body: JSON.stringify({ video_id: file.video_id, location_id: file.location_id, delete_file: true }),
      })
      if (!res.ok) throw await apiError(res)
      const sameFile = (item) =>
        item.video_id === file.video_id &&
        (!file.location_id || !item.location_id || item.location_id === file.location_id)
      const remaining = group.files.filter((item) => !sameFile(item))
      setGroups((current) =>
        (current || [])
          .map((entry) =>
            entry.jav_id === group.jav_id ? { ...entry, files: remaining } : entry
          )
          .filter((entry) => entry.files.length > 1)
      )
      if (player?.file?.video_id === file.video_id) {
        setPlayer(null)
      } else {
        setPlayer((current) => (current ? { ...current, group: { ...group, files: remaining } } : current))
      }
    } catch (err) {
      setPlayError(getErrorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  const remove = async (group, file, deleteFile) => {
    if (deleteFile) {
      const ok = window.confirm(
        zh(`确认删除这个文件？\n${file.path}`, `Delete this file?\n${file.path}`)
      )
      if (!ok) return
    }
    setBusyId(file.video_id)
    setError('')
    try {
      const res = await apiFetch('/jav/video-duplicates/delete', {
        method: 'POST',
        body: JSON.stringify({ video_id: file.video_id, location_id: file.location_id, delete_file: deleteFile }),
      })
      if (!res.ok) throw await apiError(res)
      setGroups((current) =>
        (current || [])
          .map((entry) =>
            entry.jav_id === group.jav_id
              ? { ...entry, files: entry.files.filter((item) => !(item.video_id === file.video_id && (!file.location_id || !item.location_id || item.location_id === file.location_id))) }
              : entry
          )
          .filter((entry) => entry.files.length > 1)
      )
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  // Always show 番号 / 文件 1 / 文件 2; anything beyond stays as an extra line.
  const columns = 2

  return (
    <AppModal
      ariaLabel="检查重复视频"
      className="p-4"
      contentClassName="flex max-h-[85vh] w-full max-w-[1100px] flex-col rounded-lg bg-white shadow-2xl dark:bg-ui-surface"
      onClose={onClose}
      open={open}
      zIndex={1600}
    >
      <div className="flex items-center gap-2 px-5 pb-2 pt-4">
        <div className="text-base font-semibold text-gray-900 dark:text-ui-text">
          检查重复视频
        </div>
        <div className="text-xs text-zinc-500 dark:text-ui-faint">
          {groups ? zh(`${groups.length} 部作品有多个文件`, `${groups.length} works with multiple files`) : ''}
          {stale ? (
            <span className="ml-2 text-zinc-400 dark:text-ui-faint">
              {zh(`（已忽略 ${stale} 条文件已不存在的记录）`, `(${stale} rows ignored: file no longer exists)`)}
            </span>
          ) : null}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {onShowDuplicateTag ? (
            <Button size="small" variant="outlined" onClick={() => onShowDuplicateTag()}>
              {zh('重复', 'Duplicates')}
            </Button>
          ) : null}
          <Button
            size="small"
            variant="contained"
            disabled={tagging || !groups || groups.length === 0}
            onClick={tagDuplicates}
            sx={{ bgcolor: '#7c3aed', '&:hover': { bgcolor: '#6d28d9' } }}
          >
            标记重复
          </Button>
          <Button size="small" variant="outlined" onClick={load} disabled={loading}>
            {zh('重新检查', 'Re-check')}
          </Button>
        </div>
        {loading ? <CircularProgress size={16} /> : null}
        <button
          type="button"
          className="rounded px-2 py-1 text-xl leading-none text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-ui-faint dark:hover:bg-ui-hover dark:hover:text-ui-text"
          onClick={onClose}
          aria-label={zh('关闭', 'Close')}
        >
          ×
        </button>
      </div>
      {error ? <p className="px-5 pb-2 text-sm text-red-600 dark:text-red-300">{error}</p> : null}
      {tagMessage ? (
        <p className="px-5 pb-2 text-xs text-violet-600 dark:text-violet-300">{tagMessage}</p>
      ) : null}
      <div ref={listRef} className="min-h-0 flex-1 overflow-auto px-5 pb-4">
        {player ? (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <Button size="small" variant="outlined" onClick={() => setPlayer(null)}>
                {zh('返回列表', 'Back to list')}
              </Button>
              <span className="min-w-0 flex-1 truncate text-xs text-zinc-500 dark:text-ui-faint">
                {shortPath(player.file.path)}
              </span>
            </div>
            {playError ? <p className="text-sm text-red-600 dark:text-red-300">{playError}</p> : null}
            {player.src ? (
              <div
                className="relative"
                onMouseMove={(event) => {
                  const node = event.currentTarget.querySelector('video')
                  const rect = event.currentTarget.getBoundingClientRect()
                  const total = node?.duration || 0
                  if (!total) return
                  const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
                  setHoverTime({ left: (event.clientX - rect.left), seconds: Math.round(ratio * total) })
                }}
                onMouseLeave={() => setHoverTime(null)}
              >
                <video
                  key={player.src}
                  src={player.src}
                  controls
                  autoPlay
                  className="max-h-[60vh] w-full rounded bg-black"
                />
                {hoverTime ? (
                  <div
                    className="pointer-events-none absolute -translate-x-1/2 rounded bg-black/80 px-1.5 py-0.5 text-[11px] text-white"
                    style={{ left: `${hoverTime.left}px`, bottom: '56px' }}
                  >
                    {formatClock(hoverTime.seconds)}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="flex h-40 items-center justify-center">
                <CircularProgress size={22} />
              </div>
            )}
            {(player.group?.files || []).length > 1 ? (
              <div className="rounded border border-zinc-200 p-2 dark:border-ui-border">
                <div className="mb-1 text-[11px] uppercase text-zinc-400 dark:text-ui-faint">
                  {zh('这个作品的文件', 'Files of this work')}
                </div>
                <div className="space-y-1">
                  {player.group.files.map((item, index) => {
                    const current = item.video_id === player.file.video_id && item.location_id === player.file.location_id
                    return (
                      <button
                        key={`${item.video_id}-${index}`}
                        type="button"
                        onClick={() => play(item, player.group, { fromPlayer: true })}
                        className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left text-[11px] ${
                          current
                            ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200'
                            : 'hover:bg-zinc-100 dark:hover:bg-ui-hover'
                        }`}
                      >
                        <span className="shrink-0 text-zinc-500 dark:text-ui-faint">
                          {zh(`文件 ${index + 1}`, `File ${index + 1}`)}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-zinc-600 dark:text-ui-secondary">
                          {shortPath(item.path)}
                        </span>
                        <span className="shrink-0 font-semibold text-amber-600 dark:text-amber-300">
                          {formatBytes(item.size)}
                        </span>
                        {item.duration_sec ? (
                          <span className="shrink-0 text-teal-600 dark:text-teal-300">
                            {formatRuntime(item.duration_sec)}
                          </span>
                        ) : null}
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(event) => {
                            event.stopPropagation()
                            deleteFromPlayer(item)
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.stopPropagation()
                              deleteFromPlayer(item)
                            }
                          }}
                          className="shrink-0 rounded border border-red-300 px-1.5 py-0.5 text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
                        >
                          {zh('删除', 'Delete')}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : null}
          </div>
        ) : (
        <>
        <table className="w-full table-fixed border-collapse text-left text-xs">
          <colgroup>
            <col style={{ width: '160px' }} />
            {Array.from({ length: columns }, (_, index) => (
              <col key={index} />
            ))}
          </colgroup>
          <thead className="sticky top-0 z-10 bg-white text-[11px] uppercase text-zinc-500 dark:bg-ui-surface dark:text-ui-faint">
            <tr>
              <th className="border-b border-zinc-200 py-2 pr-3 dark:border-ui-border">
                {zh('番号', 'Code')}
              </th>
              {Array.from({ length: columns }, (_, index) => (
                <th key={index} className="border-b border-zinc-200 py-2 pr-3 dark:border-ui-border">
                  {zh(`文件 ${index + 1}`, `File ${index + 1}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(groups || []).map((group) => (
              <tr
                key={group.jav_id}
                className={`align-top ${
                  activeVideoID && group.files.some((item) => item.video_id === activeVideoID)
                    ? 'bg-amber-50 dark:bg-amber-950/40'
                    : ''
                }`}
              >
                <td className="border-b border-zinc-100 py-2 pr-3 font-medium text-zinc-900 dark:border-ui-border/60 dark:text-ui-text">
                  {group.code}
                  {group.hardlink ? (
                    <div className="mt-1 block w-fit rounded bg-violet-100 px-1 py-0.5 text-[10px] font-normal text-violet-800 dark:bg-violet-950 dark:text-violet-300">
                      {zh('硬链接（删一个不省空间）', 'Hard links (one copy of data)')}
                    </div>
                  ) : null}
                  {group.near_same ? (
                    <div className="mt-1 block w-fit rounded bg-amber-100 px-1 py-0.5 text-[10px] font-normal text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                      {zh('体积几乎一致', 'Nearly same size')}
                    </div>
                  ) : group.same_duration ? (
                    <div className="mt-1 block w-fit rounded bg-sky-100 px-1 py-0.5 text-[10px] font-normal text-sky-800 dark:bg-sky-950 dark:text-sky-300">
                      {zh('片长一致', 'Same runtime')}
                    </div>
                  ) : (
                    <div className="mt-1 block w-fit rounded bg-zinc-100 px-1 py-0.5 text-[10px] font-normal text-zinc-600 dark:bg-ui-hover dark:text-ui-faint">
                      {zh('同名不同文件', 'Different files')}
                    </div>
                  )}
                </td>
                {Array.from({ length: columns }, (_, index) => {
                  const file = group.files[index]
                  const extras = index === columns - 1 ? group.files.slice(columns) : []
                  if (!file) {
                    return <td key={index} className="border-b border-zinc-100 py-2 pr-3 dark:border-ui-border/60" />
                  }
                  return (
                    <td key={index} className="border-b border-zinc-100 py-2 pr-3 dark:border-ui-border/60">
                      <div className="break-all text-zinc-500 dark:text-ui-faint">{shortPath(file.path)}</div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px]">
                        <span className="whitespace-nowrap font-semibold text-amber-600 dark:text-amber-300">
                          {formatBytes(file.size)}
                        </span>
                        {file.duration_sec ? (
                          <span className="whitespace-nowrap font-medium text-teal-600 dark:text-teal-300">
                            {formatRuntime(file.duration_sec)}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        <button
                          type="button"
                          className="rounded border border-sky-300 px-1.5 py-0.5 text-[11px] text-sky-700 hover:bg-sky-50 dark:border-sky-900 dark:text-sky-300 dark:hover:bg-sky-950"
                          onClick={() => play(file, group)}
                        >
                          {zh('播放', 'Play')}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === file.video_id}
                          className="rounded border border-red-300 px-1.5 py-0.5 text-[11px] text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
                          onClick={() => remove(group, file, true)}
                        >
                          {zh('删除文件', 'Delete')}
                        </button>
                      </div>
                      {extras.length ? (
                        <div className="mt-1 space-y-0.5 text-[11px] text-zinc-400 dark:text-ui-faint">
                          {extras.map((extra) => (
                            <div key={extra.video_id} className="break-all">
                              <span className="text-zinc-500 dark:text-ui-faint">{shortPath(extra.path)}</span>
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-amber-600 dark:text-amber-300">{formatBytes(extra.size)}</span>
                                {extra.duration_sec ? (
                                  <span className="font-medium text-teal-600 dark:text-teal-300">{formatRuntime(extra.duration_sec)}</span>
                                ) : null}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {groups && groups.length === 0 && !loading ? (
          <p className="py-6 text-center text-sm text-zinc-500 dark:text-ui-faint">
            {zh('没有发现多视频文件的作品', 'No works with multiple files')}
          </p>
        ) : null}
        </>
        )}
      </div>
    </AppModal>
  )
}
