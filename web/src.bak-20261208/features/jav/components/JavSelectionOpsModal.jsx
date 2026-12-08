import Tooltip from '@/shared/ui/Tooltip'
import { Button, IconButton, Menu, MenuItem } from '@mui/material'
import PlaylistPlayRoundedIcon from '@mui/icons-material/PlaylistPlayRounded'
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded'
import StarBorderRoundedIcon from '@mui/icons-material/StarBorderRounded'
import RemoveCircleOutlineRoundedIcon from '@mui/icons-material/RemoveCircleOutlineRounded'
import AppModal from '@/shared/ui/AppModal'
import { bulkRescrapeJav, fetchJavItem } from '@/features/jav/api'
import { saveUrlLocally } from '@/features/jav/localDownload'
import { useStore } from '@/store'
import { getErrorMessage } from '@/utils/errors'
import { zh } from '@/utils/i18n'
import { useRef, useState } from 'react'

export default function JavSelectionOpsModal({
  open,
  onClose,
  items,
  onRemoveSelected,
  onOpenTags,
  onOpenFavorites,
  onPlaySelected,
  bulkPlaybackEnabled = true,
  playing = false,
  busy = false,
}) {
  const [scrapeAnchor, setScrapeAnchor] = useState(null)
  const [downloadRun, setDownloadRun] = useState(null)
  const downloadCancel = useRef(false)

  const [scrapeRun, setScrapeRun] = useState(null)
  const scrapeController = useRef(null)
  const scrapeBusy = Boolean(scrapeRun?.active)
  if (!open) return null

  const list = Array.isArray(items) ? items : []
  const disabled = busy || playing || scrapeBusy

  const downloadBusy = Boolean(downloadRun?.active)

  const handleBulkDownload = async () => {
    if (list.length === 0) return
    downloadCancel.current = false
    let ok = 0
    let failed = 0
    let files = 0
    let browser = 0
    setDownloadRun({ active: true, index: 0, total: list.length, ok, failed, files, browser, code: '' })
    for (let i = 0; i < list.length; i += 1) {
      if (downloadCancel.current) break
      const entry = list[i]
      const code = entry?.jav_code || entry?.label || String(entry?.id ?? '')
      setDownloadRun((prev) => (prev ? { ...prev, index: i, code } : prev))
      try {
        const detail = await fetchJavItem(entry.id)
        const videos = Array.isArray(detail?.videos) ? detail.videos : []
        for (const video of videos) {
          if (downloadCancel.current) break
          const extMatch = /\.(mp4|mkv|avi|wmv|ts|mov|m4v|flv|rmvb|iso)$/i.exec(
            video?.filename || video?.path || ''
          )
          const filename = video?.filename || `${code}${extMatch ? extMatch[0] : '.mp4'}`
          // eslint-disable-next-line no-await-in-loop
          const where = await saveUrlLocally(
            `/videos/${video.id}/stream?download=1&filename=${encodeURIComponent(filename)}`,
            filename
          )
          files += 1
          if (where === 'browser') browser += 1
        }
        ok += 1
      } catch (err) {
        failed += 1
      }
      setDownloadRun((prev) => (prev ? { ...prev, ok, failed, files, browser } : prev))
    }
    setDownloadRun((prev) => (prev ? { ...prev, active: false, ok, failed, files, browser } : prev))
  }

  const scrapeOptions = [
    { scope: 'all', label: zh('全部重刮削', 'Rescrape everything') },
    { scope: 'actresses', label: zh('只刮削女优', 'Actresses only') },
    { scope: 'male_actors', label: zh('只刮削男优', 'Male actors only') },
    { scope: 'description', label: zh('只刮削简介', 'Synopsis only') },
    { scope: 'sample_images', label: zh('只刮削剧照', 'Screenshots only') },
  ]

  const runBulkScrape = async (scope) => {
    setScrapeAnchor(null)
    if (!list.length || scrapeBusy) return
    const ids = list.map((item) => Number(item.id)).filter((id) => Number.isFinite(id) && id > 0)
    const controller = new AbortController()
    scrapeController.current = controller
    setScrapeRun({
      active: true,
      index: 0,
      total: ids.length,
      ok: 0,
      skipped: 0,
      failed: 0,
      code: '',
      cancelled: false,
      error: '',
    })
    try {
      await bulkRescrapeJav(ids, scope, {
        signal: controller.signal,
        onEvent: (event) => {
          if (event?.type === 'start') {
            setScrapeRun((current) => ({ ...current, total: event.total }))
          } else if (event?.type === 'progress') {
            if (event.item) useStore.getState().patchJavItem?.(event.item)
            setScrapeRun((current) => ({
              ...current,
              index: event.index,
              total: event.total,
              ok: event.ok,
              skipped: event.skipped,
              failed: event.failed,
              code: event.code || current.code,
            }))
          } else if (event?.type === 'done') {
            setScrapeRun((current) => ({
              ...current,
              active: false,
              index: event.total,
              ok: event.ok,
              skipped: event.skipped,
              failed: event.failed,
            }))
          } else if (event?.type === 'cancelled') {
            setScrapeRun((current) => ({ ...current, active: false, cancelled: true }))
          }
        },
      })
    } catch (err) {
      if (controller.signal.aborted) {
        setScrapeRun((current) => (current ? { ...current, active: false, cancelled: true } : current))
      } else {
        setScrapeRun((current) => (current ? { ...current, active: false, error: getErrorMessage(err) } : current))
      }
    } finally {
      scrapeController.current = null
    }
  }

  const cancelBulkScrape = () => {
    scrapeController.current?.abort()
  }

  return (
    <AppModal
      ariaLabel={zh('已选择 JAV', 'Selected JAV items')}
      className="px-4"
      closeDisabled={disabled}
      contentClassName="w-full max-w-lg rounded-lg bg-white dark:bg-ui-surface p-4 shadow-xl"
      onClose={onClose}
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-base font-semibold">
          {zh(`已选择 ${list.length} 部 JAV`, `${list.length} JAV items selected`)}
        </h2>
        <button
          type="button"
          onClick={onClose}
          disabled={disabled}
          className="rounded px-2 py-1 text-gray-500 hover:bg-gray-100 dark:text-ui-faint dark:hover:bg-ui-hover"
          aria-label={zh('关闭', 'Close')}
        >
          ✕
        </button>
      </div>
      <ul className="max-h-[60vh] space-y-1 overflow-y-auto rounded border bg-gray-50 p-2 text-sm dark:bg-ui-canvas">
        {list.map((item) => (
          <li key={item.id} className="flex min-w-0 items-center gap-2 rounded px-2 py-1">
            <span
              className="min-w-0 flex-1 truncate text-gray-800 dark:text-ui-text"
              title={item.label}
            >
              {item.jav_code ? <span className="mr-2 font-medium">{item.jav_code}</span> : null}
              {item.label !== item.jav_code ? item.label : null}
            </span>
            <Tooltip title={zh('移除所选', 'Remove from selection')} arrow>
              <span>
                <IconButton
                  size="small"
                  color="error"
                  onClick={() => onRemoveSelected(item.id)}
                  disabled={disabled}
                  aria-label={zh('移除所选', 'Remove from selection')}
                  className="!h-6 !w-6 !p-0"
                >
                  <RemoveCircleOutlineRoundedIcon fontSize="inherit" />
                </IconButton>
              </span>
            </Tooltip>
          </li>
        ))}
      </ul>
      {scrapeRun ? (
        <div className="mt-3 rounded-lg border border-sky-100 bg-sky-50/60 px-3 py-2 dark:border-ui-border dark:bg-ui-canvas">
          <div className="flex items-center justify-between gap-2 text-xs text-sky-800 dark:text-ui-secondary">
            <span>
              {scrapeRun.active
                ? zh('正在刮削', 'Rescraping')
                : scrapeRun.cancelled
                  ? zh('已取消', 'Cancelled')
                  : zh('已完成', 'Finished')}{' '}
              {scrapeRun.index}/{scrapeRun.total}
            </span>
            <span>
              {zh(
                `更新 ${scrapeRun.ok} · 跳过 ${scrapeRun.skipped} · 失败 ${scrapeRun.failed}`,
                `${scrapeRun.ok} updated · ${scrapeRun.skipped} skipped · ${scrapeRun.failed} failed`
              )}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded bg-sky-100 dark:bg-ui-border">
            <div
              className="h-full bg-sky-500 transition-all"
              style={{
                width: `${scrapeRun.total ? Math.round((scrapeRun.index / scrapeRun.total) * 100) : 0}%`,
              }}
            />
          </div>
          {scrapeRun.code ? (
            <p className="mt-1 text-[11px] text-sky-700 dark:text-ui-faint">{scrapeRun.code}</p>
          ) : null}
          {scrapeRun.error ? (
            <p className="mt-1 text-[11px] text-red-600 dark:text-red-300">{scrapeRun.error}</p>
          ) : null}
          {scrapeRun.active ? (
            <button
              type="button"
              onClick={cancelBulkScrape}
              className="mt-2 rounded border border-sky-200 bg-white px-2 py-1 text-[11px] text-sky-700 transition hover:bg-sky-50 dark:border-ui-border dark:bg-ui-surface dark:text-ui-secondary"
            >
              {zh('取消刮削', 'Cancel')}
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button
          variant="outlined"
          size="small"
          onClick={(event) => setScrapeAnchor(event.currentTarget)}
          disabled={list.length === 0 || disabled}
        >
          {scrapeBusy ? zh('刮削中…', 'Rescraping...') : zh('刮削', 'Rescrape')}
        </Button>
        <Menu
          anchorEl={scrapeAnchor}
          open={Boolean(scrapeAnchor)}
          onClose={() => setScrapeAnchor(null)}
          disableScrollLock
        >
          {scrapeOptions.map((option) => (
            <MenuItem key={option.scope} onClick={() => void runBulkScrape(option.scope)}>
              {option.label}
            </MenuItem>
          ))}
        </Menu>
        <Button
          variant="outlined"
          size="small"
          onClick={onOpenTags}
          disabled={list.length === 0 || disabled}
        >
          {zh('添加标签', 'Add Tags')}
        </Button>
        <Button
          variant="outlined"
          size="small"
          onClick={onOpenFavorites}
          disabled={list.length === 0 || disabled}
          startIcon={<StarBorderRoundedIcon fontSize="inherit" />}
        >
          {zh('加入收藏夹', 'Add to favorites')}
        </Button>
        <Button
          variant="outlined"
          size="small"
          onClick={() => void handleBulkDownload()}
          disabled={list.length === 0 || disabled || downloadBusy}
          startIcon={<DownloadRoundedIcon fontSize="inherit" />}
        >
          {downloadBusy
            ? zh(`下载中 ${downloadRun.index + 1}/${downloadRun.total}`, `Downloading ${downloadRun.index + 1}/${downloadRun.total}`)
            : zh('下载', 'Download')}
        </Button>
        {downloadRun && downloadRun.files > 0 ? (
          <p className="mt-2 w-full text-[11px] text-zinc-500 dark:text-ui-faint">
            {downloadRun.active ? zh('正在下载', 'Downloading') : zh('已结束', 'Finished')}
            {' · '}
            {zh(`文件 ${downloadRun.files}`, `${downloadRun.files} files`)}
            {downloadRun.browser > 0
              ? zh(
                  ` · 其中 ${downloadRun.browser} 个交给浏览器（多文件下载需允许本站点）`,
                  ` · ${downloadRun.browser} handed to the browser (allow multiple downloads)`
                )
              : ''}
            {downloadRun.failed > 0 ? zh(` · 失败 ${downloadRun.failed}`, ` · ${downloadRun.failed} failed`) : ''}
          </p>
        ) : null}
        <Button
          variant="contained"
          size="small"
          onClick={onPlaySelected}
          disabled={list.length === 0 || !bulkPlaybackEnabled || disabled}
          startIcon={<PlaylistPlayRoundedIcon fontSize="inherit" />}
        >
          {playing ? zh('正在播放…', 'Playing...') : zh('播放全部', 'Play all')}
        </Button>
      </div>
    </AppModal>
  )
}
