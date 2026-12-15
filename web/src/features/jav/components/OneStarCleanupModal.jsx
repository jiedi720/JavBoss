import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, CircularProgress, LinearProgress } from '@mui/material'
import AppModal from '@/shared/ui/AppModal'
import JavHoverCard from '@/features/jav/components/JavHoverCard'
import { zh } from '@/utils/i18n'
import { getErrorMessage } from '@/utils/errors'
import {
  fetchOneStarCleanupPreview,
  triggerOneStarCleanup,
  fetchOneStarCleanupStatus,
} from '@/features/jav/api'

const POLL_MS = 3000
const SUMMARY_TAIL_LINES = 20

function isAbortError(err) {
  return Boolean(err && (err.name === 'AbortError' || err.code === 'ABORT_ERR'))
}

function summaryTail(summary) {
  let text = ''
  if (Array.isArray(summary)) text = summary.join('\n')
  else if (summary != null) text = String(summary)
  if (!text.trim()) return ''
  return text.split('\n').slice(-SUMMARY_TAIL_LINES).join('\n')
}

// 两步确认：第一步只拉只读预览并说明后果；第二步才 POST trigger，然后 5 秒轮询状态。
// 真正的删除由宿主脚本完成，这里只负责确认 / 触发 / 展示结果。
export default function OneStarCleanupModal({ open, onClose, onOpenJav }) {
  const [preview, setPreview] = useState(null)
  const [previewItems, setPreviewItems] = useState([])
  const [previewLoading, setPreviewLoading] = useState(false)
  const [state, setState] = useState('idle')
  const [statusData, setStatusData] = useState(null)
  const [error, setError] = useState('')
  const [triggering, setTriggering] = useState(false)
  const intervalRef = useRef(null)
  const abortRef = useRef(null)

  const stopPolling = useCallback(() => {
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current)
      intervalRef.current = null
    }
  }, [])

  const runRequest = useCallback(async (fn) => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    try {
      return await fn(controller.signal)
    } finally {
      if (abortRef.current === controller) abortRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!open) {
      stopPolling()
      return undefined
    }
    let cancelled = false
    setPreview(null)
    setPreviewItems([])
    setPreviewLoading(true)
    setState('idle')
    setStatusData(null)
    setError('')
    setTriggering(false)
    runRequest((signal) => fetchOneStarCleanupPreview({ signal }))
      .then((data) => {
        if (!cancelled) {
          setPreview(Number(data?.rating1_in_library) || 0)
          setPreviewItems(Array.isArray(data?.items) ? data.items : [])
        }
      })
      .catch((err) => {
        if (!cancelled && !isAbortError(err)) setError(getErrorMessage(err))
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, runRequest, stopPolling])

  // 卸载时同时清掉轮询定时器和未完成的请求。
  useEffect(
    () => () => {
      stopPolling()
      abortRef.current?.abort()
    },
    [stopPolling]
  )

  const poll = useCallback(async () => {
    try {
      const data = await runRequest((signal) => fetchOneStarCleanupStatus({ signal }))
      if (!data || typeof data !== 'object') return
      setStatusData(data)
      const next = String(data.state || 'idle')
      setState(next)
      setError('')
      if (next === 'done' || next === 'failed') stopPolling()
    } catch (err) {
      if (isAbortError(err)) return
      setError(getErrorMessage(err))
    }
  }, [runRequest, stopPolling])

  const handleTrigger = async () => {
    setError('')
    setTriggering(true)
    try {
      const data = await runRequest((signal) => triggerOneStarCleanup({ signal }))
      if (data && typeof data === 'object' && data.state) {
        setStatusData(data)
        setState(String(data.state))
      } else {
        setState('queued')
      }
      stopPolling()
      intervalRef.current = window.setInterval(() => {
        void poll()
      }, POLL_MS)
      void poll()
    } catch (err) {
      if (!isAbortError(err)) setError(getErrorMessage(err))
    } finally {
      setTriggering(false)
    }
  }

  const isRunning = state === 'queued' || state === 'running'
  const isTerminal = state === 'done' || state === 'failed'
  const rc = statusData?.rc
  const cleanupProgress = Math.max(0, Math.min(100, Math.floor(Number(statusData?.progress) || 0)))
  const cleanupStage = typeof statusData?.stage === 'string' ? statusData.stage.trim() : ''
  let statusLabel = ''
  if (state === 'queued') statusLabel = zh('已排队，等待后台开始…', 'Queued, waiting for the job to start…')
  else if (state === 'running') statusLabel = zh('运行中…', 'Running…')
  else if (state === 'done') statusLabel = zh(`完成（rc=${rc ?? 0}）`, `Done (rc=${rc ?? 0})`)
  else if (state === 'failed') statusLabel = zh(`失败（rc=${rc ?? 1}）`, `Failed (rc=${rc ?? 1})`)
  const tail = summaryTail(statusData?.summary)

  return (
    <AppModal
      ariaLabel={zh('1星清理', '1-star cleanup')}
      className="p-4"
      contentClassName="flex max-h-[85vh] w-full max-w-[720px] flex-col rounded-lg bg-white shadow-2xl dark:bg-ui-surface"
      onClose={onClose}
      open={open}
      zIndex={1600}
    >
      <div className="flex items-center gap-2 px-5 pb-2 pt-4">
        <div className="text-base font-semibold text-gray-900 dark:text-ui-text">
          {zh('1星清理（手动强制·不看时段）', '1-star cleanup (manual force, ignore time window)')}
        </div>
        <button
          type="button"
          className="ml-auto rounded px-2 py-1 text-xl leading-none text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-ui-faint dark:hover:bg-ui-hover dark:hover:text-ui-text"
          onClick={onClose}
          aria-label={zh('关闭', 'Close')}
        >
          ×
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-5 pb-4 text-sm leading-relaxed text-gray-700 dark:text-ui-text">
        {previewLoading ? (
          <p className="text-zinc-500 dark:text-ui-faint">{zh('正在预览…', 'Loading preview…')}</p>
        ) : (
          <p className="font-medium">
            {zh(
              `当前在库 1 星作品约 ${preview ?? 0} 部`,
              `About ${preview ?? 0} one-star works are in the library`
            )}
          </p>
        )}

        {!previewLoading && previewItems.length ? (
          <div className="mt-2">
            <ul className="max-h-40 overflow-auto rounded border border-zinc-200 px-3 py-1.5 text-xs dark:border-ui-border">
              {previewItems.map((item) => (
                <li key={item.jav_id} className="flex gap-2 py-0.5">
                  <JavHoverCard
                    javId={item.jav_id}
                    code={item.code}
                    onOpenItem={onOpenJav}
                    zIndex={1700}   // AppModal 的 MUI Modal root 是 1600，1400 会被弹窗盖住
                    className="shrink-0 cursor-default rounded px-1 font-medium tabular-nums transition-colors hover:bg-zinc-100 hover:text-blue-600 hover:underline hover:underline-offset-2 dark:hover:bg-ui-hover dark:hover:text-blue-300"
                  >
                    {item.code}
                  </JavHoverCard>
                  <span className="min-w-0 truncate text-zinc-500 dark:text-ui-faint">
                    {item.zh_title || item.title}
                  </span>
                </li>
              ))}
            </ul>
            {preview > previewItems.length ? (
              <p className="mt-1 text-[11px] text-zinc-400 dark:text-ui-faint">
                {zh(`仅列出前 ${previewItems.length} 部`, `Showing the first ${previewItems.length} only`)}
              </p>
            ) : null}
          </div>
        ) : null}

        <p className="mt-3">{zh('点击「强制清理」后，后台脚本将执行：', 'Clicking “Force cleanup” makes the host script:')}</p>
        <ul className="mt-1 list-disc pl-6">
          <li>{zh('本地视频删除，元数据移入 /G/Trash', 'Delete local videos and move metadata into /G/Trash')}</li>
          <li>{zh('云盘对应条目移到 /LTX_Trash', 'Move matching cloud-drive entries into /LTX_Trash')}</li>
          <li>{zh('qB 删种并摘掉 pt-tools 保护标签', 'Remove torrents from qB and drop pt-tools protection tags')}</li>
          <li>{zh('SakuraMedia 屏蔽', 'Block entries in SakuraMedia')}</li>
        </ul>

        <p className="mt-3 text-zinc-500 dark:text-ui-faint">
          {zh(
            '删除不可撤销，后台最多等 1 分钟开始；若例行任务正占锁，会等它跑完（最长 15 分钟）。',
            'Deletion is irreversible. The job starts within at most 1 minute; if a routine task holds the lock, it waits for that task to finish (up to 15 minutes).'
          )}
        </p>

        {statusLabel ? (
          <div className="mt-4 flex items-center gap-2">
            <span
              className={
                state === 'failed'
                  ? 'font-semibold text-red-600 dark:text-red-300'
                  : state === 'done'
                    ? 'font-semibold text-emerald-600 dark:text-emerald-300'
                    : 'font-semibold text-sky-600 dark:text-sky-300'
              }
            >
              {statusLabel}
            </span>
            {isRunning ? <CircularProgress size={14} /> : null}
          </div>
        ) : null}

        {isRunning || isTerminal ? (
          <div className="mt-3">
            <LinearProgress variant="determinate" value={cleanupProgress} />
            <div className="mt-1 flex justify-between gap-2 text-[11px] text-zinc-500 dark:text-ui-faint">
              <span className="min-w-0 truncate">{cleanupStage || statusLabel}</span>
              <span className="shrink-0 tabular-nums">{cleanupProgress}%</span>
            </div>
          </div>
        ) : null}

        {tail ? (
          <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-zinc-100 p-3 font-mono text-xs text-zinc-700 dark:bg-ui-hover dark:text-ui-text">
            {tail}
          </pre>
        ) : null}
      </div>

      {error ? (
        <p className="px-5 pb-2 text-sm text-red-600 dark:text-red-300" role="alert">
          {error}
        </p>
      ) : null}

      <div className="flex justify-end gap-2 px-5 pb-4 pt-2">
        <Button size="small" variant="outlined" onClick={onClose}>
          {isTerminal ? zh('关闭', 'Close') : zh('取消', 'Cancel')}
        </Button>
        {isRunning ? (
          <Button size="small" variant="contained" disabled>
            {zh('清理中…', 'Cleaning…')}
          </Button>
        ) : null}
        {!isRunning && !isTerminal ? (
          <Button
            size="small"
            variant="contained"
            color="warning"
            onClick={handleTrigger}
            disabled={triggering || previewLoading}
          >
            {zh('强制清理', 'Force cleanup')}
          </Button>
        ) : null}
      </div>
    </AppModal>
  )
}
