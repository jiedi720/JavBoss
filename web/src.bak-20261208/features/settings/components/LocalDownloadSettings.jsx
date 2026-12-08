import { useCallback, useEffect, useState } from 'react'

import { zh } from '@/utils/i18n'
import {
  DEFAULT_HINT,
  chooseDownloadDir,
  clearDownloadDir,
  getDownloadDir,
  isSecureContext,
  isSupported,
} from '@/features/jav/localDownload'

// 设置里的「下载到本地」一节：选一次目录，以后卡片上的下载按钮直接写进去。
export default function LocalDownloadSettings() {
  const [dirName, setDirName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const supported = isSupported()
  const secure = isSecureContext()
  const isBrave =
    typeof navigator !== 'undefined' &&
    (Boolean(navigator.brave) || /Brave/i.test(navigator.userAgent || ''))

  const refresh = useCallback(async () => {
    const handle = await getDownloadDir()
    setDirName(handle?.name || '')
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  const pick = async () => {
    setBusy(true)
    setError('')
    try {
      const handle = await chooseDownloadDir()
      if (handle) setDirName(handle.name)
    } catch (err) {
      if (err?.name !== 'AbortError') setError(err?.message || String(err))
    } finally {
      setBusy(false)
    }
  }

  const clear = async () => {
    await clearDownloadDir()
    setDirName('')
  }

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-ui-border dark:bg-ui-surface">
        <h3 className="text-base font-semibold text-zinc-900 dark:text-ui-text">
          {zh('下载到本地', 'Save to this computer')}
        </h3>
        <p className="mt-1 text-sm text-zinc-500 dark:text-ui-faint">
          {zh(
            '卡片上的「下载到本地」按钮会把 NAS 里的视频存到这个目录。',
            'The download button on each cover saves the NAS file into this folder.'
          )}
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1 rounded-lg border border-zinc-200 px-3 py-2 text-sm dark:border-ui-border">
            <span className="text-zinc-500 dark:text-ui-faint">
              {zh('当前目录：', 'Folder: ')}
            </span>
            <span className="font-medium text-zinc-900 dark:text-ui-text">
              {dirName || zh(`未设置（默认提示 ${DEFAULT_HINT}）`, `Not set (hint ${DEFAULT_HINT})`)}
            </span>
          </div>
          <button
            type="button"
            onClick={pick}
            disabled={!supported || busy}
            className="rounded-lg bg-zinc-900 px-3 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-ui-accent dark:hover:bg-ui-accent/90"
          >
            {busy ? zh('选择中…', 'Choosing…') : zh('选择目录…', 'Choose folder…')}
          </button>
          {dirName ? (
            <button
              type="button"
              onClick={clear}
              className="rounded-lg border border-zinc-200 px-3 py-2 text-sm text-zinc-600 transition hover:bg-zinc-50 dark:border-ui-border dark:text-ui-faint dark:hover:bg-ui-hover"
            >
              {zh('清除', 'Clear')}
            </button>
          ) : null}
        </div>

        {!supported ? (
          <div className="mt-3 space-y-1 text-xs text-amber-600 dark:text-amber-400">
            {!secure ? (
              <>
                <p>
                  {zh(
                    '当前是用 http:// 打开的，浏览器出于安全限制不提供「直接写入指定目录」的能力（必须 https 或 localhost）。',
                    'This page is served over http://, so the browser blocks writing to a chosen folder (https or localhost required).'
                  )}
                </p>
                <p>
                  {zh(
                    '办法：用 https://192.168.66.88:8663 打开本页（首次会提示证书不受信任，点「高级 → 继续前往」即可），回来这里就能直接选目录；或者把 Chrome / Edge 的「下载文件保存位置」设成 E:\\，卡片下载按钮会存到那里。',
                    'Fix: open this page at https://192.168.66.88:8663 (accept the self-signed certificate once via Advanced → Proceed), then pick a folder here; or set Chrome/Edge download folder to E:\\ and use the plain download.'
                  )}
                </p>
              </>
            ) : isBrave ? (
              <>
                <p>
                  {zh(
                    'Brave 出于隐私默认禁用了「直接写入指定目录」这个浏览器能力，所以这里选不了目录。',
                    'Brave disables the pick-a-folder capability by default for privacy, so no folder can be chosen here.'
                  )}
                </p>
                <p>
                  {zh(
                    '办法：在 brave://settings/downloads 把「下载位置」改成 E:\，卡片上的下载按钮就会存到那里（文件名会自动带上番号）；或者用 Chrome / Edge 打开 https://192.168.66.88:8663 就能直接选目录。',
                    'Fix: set brave://settings/downloads to E:\ and the button saves there; or open https://192.168.66.88:8663 in Chrome / Edge to pick a folder directly.'
                  )}
                </p>
              </>
            ) : (
              <p>
                {zh(
                  '当前浏览器不支持直接写入指定目录（需要 Chrome / Edge），下载会存进浏览器默认下载位置。',
                  'This browser cannot write to a chosen folder (Chrome / Edge only); files go to its default download location.'
                )}
              </p>
            )}
          </div>
        ) : (
          <p className="mt-3 text-xs text-zinc-400 dark:text-ui-faint">
            {zh(
              '首次使用点卡片上的下载按钮时，浏览器会再请求一次目录写入权限。',
              'The first download asks the browser once more for write permission.'
            )}
          </p>
        )}
        <p className="mt-3 text-[11px] leading-5 text-zinc-400 dark:text-ui-faint">
          {zh('诊断：', 'Diagnostics: ')}
          {`origin=${typeof window !== 'undefined' ? window.location.origin : '-'} · secure=${
            secure ? 'yes' : 'no'
          } · picker=${typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function' ? 'yes' : 'no'}`}
        </p>
        {error ? <p className="mt-2 text-xs text-red-500">{error}</p> : null}
      </section>
    </div>
  )
}
