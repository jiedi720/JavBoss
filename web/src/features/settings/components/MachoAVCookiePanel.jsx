import { useEffect, useState } from 'react'
import { fetchConfig, updateConfig } from '@/features/settings/api'
import { zh } from '@/utils/i18n'
import { getErrorMessage } from '@/utils/errors'

// macho-av 用 JavaScript 反爬，只有带浏览器里那枚 wssplashchk cookie 才给正文。
// 留空表示匿名请求（会拿到验证页）。
export default function MachoAVCookiePanel() {
  const [cookie, setCookie] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    fetchConfig()
      .then((cfg) => {
        if (!cancelled) setCookie(String(cfg.jav_machoav_cookie || ''))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const saveCookie = async () => {
    if (saving) return
    setSaving(true)
    setSaved(false)
    setError('')
    try {
      await updateConfig({ jav_machoav_cookie: cookie.trim() })
      setSaved(true)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-ui-border dark:bg-ui-surface">
      <h4 className="text-[13px] font-semibold text-zinc-800 dark:text-ui-text">
        {zh('macho-av Cookie（可选）', 'macho-av cookie (optional)')}
      </h4>
      <p className="mt-1 text-xs leading-5 text-zinc-500 dark:text-ui-faint">
        {zh(
          'macho-av.net 有 JavaScript 反爬，没带通行 cookie 只会拿到验证页。从浏览器里复制 wssplashchk=… 整段粘进来保存；cookie 会过期，失效后再贴新的。',
          'macho-av.net protects its pages with a JavaScript challenge. Paste the wssplashchk cookie from your browser to read work pages; it expires, so refresh it when scraping stops working.'
        )}
      </p>
      <div className="mt-2 flex items-start gap-2">
        <textarea
          value={cookie}
          onChange={(event) => {
            setCookie(event.target.value)
            setSaved(false)
          }}
          rows={2}
          placeholder="wssplashchk=…"
          className="min-w-0 flex-1 rounded-lg border border-zinc-200 bg-white px-2 py-1.5 font-mono text-[11px] leading-5 dark:border-ui-border dark:bg-ui-canvas dark:text-ui-text"
        />
        <button
          type="button"
          onClick={() => void saveCookie()}
          disabled={saving}
          className="shrink-0 rounded-lg bg-ui-primary px-3 py-1.5 text-xs font-medium text-white transition hover:bg-ui-primary-hover disabled:opacity-60"
        >
          {saving ? zh('保存中…', 'Saving...') : zh('保存 Cookie', 'Save cookie')}
        </button>
      </div>
      {saved && (
        <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">{zh('已保存', 'Saved')}</p>
      )}
      {error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </section>
  )
}
