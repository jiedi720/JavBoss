import { useEffect, useState } from 'react'
import { fetchConfig, updateConfig, testJavDBCookie } from '@/features/settings/api'
import { zh } from '@/utils/i18n'
import { getErrorMessage } from '@/utils/errors'

// JavDB Cookie 面板：JavDB 偶尔会把刮削请求跳到登录页，粘一份已登录的 Cookie
// 就能继续匿名抓不到的内容。留空表示匿名请求。
export default function JavDbCookiePanel() {
  const [cookie, setCookie] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    fetchConfig()
      .then((cfg) => {
        if (!cancelled) setCookie(String(cfg.javdb_cookie || ''))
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
      await updateConfig({ javdb_cookie: cookie.trim() })
      setSaved(true)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const runTest = async () => {
    if (testing) return
    setTesting(true)
    setResult(null)
    setError('')
    try {
      setResult(await testJavDBCookie(cookie.trim()))
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setTesting(false)
    }
  }

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-ui-border dark:bg-ui-surface">
      <h4 className="text-[13px] font-semibold text-zinc-800 dark:text-ui-text">
        {zh('JavDB Cookie（可选）', 'JavDB cookie (optional)')}
      </h4>
      <p className="mt-1 text-xs leading-5 text-zinc-500 dark:text-ui-faint">
        {zh(
          'JavDB 偶尔把请求跳到登录页导致「需要登录」。把浏览器里已登录 javdb.com 的 Cookie 整串粘进来保存即可，留空表示匿名请求。',
          'JavDB sometimes redirects scraping to its login page. Paste the cookie from a signed-in javdb.com browser session here; leave empty for anonymous requests.'
        )}
      </p>
      <div className="mt-2 flex items-start gap-2">
        <textarea
          value={cookie}
          onChange={(event) => setCookie(event.target.value)}
          rows={2}
          placeholder="over18=1; _jdb_session=…"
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
        <button
          type="button"
          onClick={() => void runTest()}
          disabled={testing}
          className="shrink-0 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-60 dark:border-ui-border dark:bg-ui-surface dark:text-ui-secondary dark:hover:bg-ui-hover"
        >
          {testing ? zh('测试中…', 'Testing...') : zh('测试 Cookie', 'Test cookie')}
        </button>
      </div>
      {saved && (
        <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">{zh('已保存', 'Saved')}</p>
      )}
      {result && (
        <p
          className={`mt-1 text-xs ${result.valid ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}
        >
          {zh(result.message_zh, result.message_en)}
          {typeof result.elapsed_ms === 'number' ? `（${result.elapsed_ms} ms）` : ''}
        </p>
      )}
      {error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </section>
  )
}
