import AddRoundedIcon from '@mui/icons-material/AddRounded'
import ArrowDownwardRoundedIcon from '@mui/icons-material/ArrowDownwardRounded'
import ArrowUpwardRoundedIcon from '@mui/icons-material/ArrowUpwardRounded'
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded'
import EditRoundedIcon from '@mui/icons-material/EditRounded'
import { Rating, Switch } from '@mui/material'
import { useEffect, useMemo, useState } from 'react'
import { updateConfig } from '@/features/settings/api'
import { testTitleTranslation, testTitleTranslationModels } from '@/features/jav/api'
import { parseTranslationConfig } from '@/features/jav/titleTranslation'
import { configFlag } from '@/utils/config'
import { getErrorMessage } from '@/utils/errors'
import { zh } from '@/utils/i18n'
import { useStore } from '@/store'

// JAV synopsis translation: one switch pair plus an ordered provider chain.
// Providers are tried from top to bottom, so a provider whose quota ran out
// simply hands the request to the next one. Keys/models live in the shared
// provider configuration below, the chain only stores the order.
export default function JavDescriptionTranslationSettings() {
  const config = useStore((state) => state.config)
  const catalog = useMemo(() => {
    const parsed = parseTranslationConfig(config?.jav_title_translation_catalog, [])
    return Array.isArray(parsed) ? parsed : []
  }, [config])
  const profiles = useMemo(() => {
    const parsed = parseTranslationConfig(config?.jav_title_translation_profiles, {})
    return parsed && typeof parsed === 'object' ? parsed : {}
  }, [config])
  const storedChain = useMemo(() => {
    const parsed = parseTranslationConfig(config?.jav_description_translation_providers, [])
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : []
  }, [config])

  const [chain, setChain] = useState(storedChain)
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [pick, setPick] = useState('')
  const [renamingId, setRenamingId] = useState('')
  const [renameValue, setRenameValue] = useState('')
  const [testingId, setTestingId] = useState('')
  const [testResults, setTestResults] = useState({})

  useEffect(() => {
    setChain(storedChain)
  }, [storedChain])

  const enabled = configFlag(config?.jav_description_translation_enabled)
  const minRating = (() => {
    const raw = Number(config?.jav_description_translation_min_rating)
    return Number.isFinite(raw) && raw >= 0 && raw <= 5 ? raw : 2
  })()
  const automatic = configFlag(config?.jav_description_translation_auto_enabled)
  const busy = Boolean(pending)

  const save = async (patch, key) => {
    if (busy) return
    setPending(key)
    setError('')
    setSaved(false)
    try {
      const cfg = await updateConfig(patch)
      useStore.getState().updateQuery((state) => ({ config: { ...state.config, ...cfg } }))
      setSaved(true)
      window.setTimeout(() => setSaved(false), 2500)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setPending('')
    }
  }

  const saveChain = (next) => {
    setChain(next)
    void save({ jav_description_translation_providers: next }, 'chain')
  }

  const move = (index, delta) => {
    const target = index + delta
    if (target < 0 || target >= chain.length) return
    const next = [...chain]
    ;[next[index], next[target]] = [next[target], next[index]]
    saveChain(next)
  }

  const providerName = (id) => catalog.find((item) => item.id === id)?.name || id
  const providerModel = (id) => {
    const model = String(profiles?.[id]?.model || '').trim()
    return model || zh('未配置模型', 'No model configured')
  }
  const isCustomProvider = (id) => String(id || '').startsWith('custom')

  const testProvider = async (id) => {
    if (testingId) return
    setTestingId(id)
    setTestResults((current) => ({ ...current, [id]: null }))
    const profile = profiles?.[id] || {}
    const models = [...new Set([String(profile.model || '').trim(), ...(Array.isArray(profile.models) ? profile.models : [])].filter(Boolean))]
    try {
      if (models.length > 1) {
        const payload = await testTitleTranslationModels({
          provider: id,
          profile: {},
          prompt: '',
          title: 'テスト用のサンプルタイトル',
        })
        const rows = (Array.isArray(payload?.results) ? payload.results : []).map((row) => ({
          model: row.model || '',
          ok: Boolean(row.ok),
          message: row.ok
            ? `${Number(row.seconds || 0).toFixed(1)}s · ${String(row.zh_title || '').slice(0, 30)}`
            : String(row.error || zh('失败', 'Failed')),
        }))
        setTestResults((current) => ({ ...current, [id]: { multi: true, rows } }))
      } else {
        const started = Date.now()
        const result = await testTitleTranslation({
          provider: id,
          profile: {},
          prompt: '',
          title: 'テスト用のサンプルタイトル',
        })
        const text = String(result?.zh_title || '').trim()
        const seconds = ((Date.now() - started) / 1000).toFixed(1)
        setTestResults((current) => ({
          ...current,
          [id]: text
            ? { ok: true, message: `${seconds}s · ${text.slice(0, 40)}` }
            : { ok: false, message: zh('没有返回译文', 'No translation returned') },
        }))
      }
    } catch (err) {
      setTestResults((current) => ({ ...current, [id]: { ok: false, message: getErrorMessage(err) } }))
    } finally {
      setTestingId('')
    }
  }


  const startRename = (id) => {
    setRenamingId(id)
    setRenameValue(providerName(id))
  }

  const commitRename = async (id) => {
    const name = renameValue.trim()
    setRenamingId('')
    if (!name && !providerName(id)) return
    setPending(`rename-${id}`)
    setError('')
    try {
      const cfg = await updateConfig({ jav_title_translation_profiles: { [id]: { name } } })
      useStore.getState().updateQuery((state) => ({ config: { ...state.config, ...cfg } }))
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setPending('')
    }
  }

  const available = catalog.filter((item) => !chain.includes(item.id))

  return (
    <section
      aria-label={zh('JAV 简介翻译', 'JAV synopsis translation')}
      className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-ui-border dark:bg-ui-surface"
    >
      <header className="flex items-center justify-between gap-6 px-5 py-4">
        <div>
          <label
            htmlFor="description-translation-enabled"
            className="cursor-pointer text-sm font-semibold text-zinc-900 dark:text-ui-text"
          >
            {zh('JAV 简介翻译', 'JAV synopsis translation')}
          </label>
          <p className="mt-1 text-xs leading-5 text-zinc-500 dark:text-ui-faint">
            {zh(
              '用 AI 把作品简介翻成中文，原文保留、译文单独存放，翻过的不再重复翻译。',
              'Translate synopses with AI. The original stays untouched, results are cached, and empty synopses are skipped.'
            )}
          </p>
        </div>
        <Switch
          size="small"
          checked={enabled}
          disabled={busy}
          onChange={(_, checked) => void save({ jav_description_translation_enabled: checked }, 'enabled')}
          slotProps={{ input: { id: 'description-translation-enabled', 'aria-label': zh('JAV 简介翻译', 'JAV synopsis translation') } }}
        />
      </header>

      {enabled && (
        <div className="divide-y divide-zinc-100 border-t border-zinc-100 dark:divide-ui-border dark:border-ui-border">
          <div className="flex items-center justify-between gap-6 px-5 py-4">
            <div>
              <label
                htmlFor="description-translation-auto"
                className="cursor-pointer text-sm font-medium text-zinc-700 dark:text-ui-secondary"
              >
                {zh('打开详情时自动翻译', 'Translate when opening the detail page')}
              </label>
              <p className="mt-1 text-xs leading-5 text-zinc-500 dark:text-ui-faint">
                {zh(
                  '只翻译还没译过、且简介不为空的作品；已译过的直接显示缓存。',
                  'Only translates works with a synopsis and no cached translation yet.'
                )}
              </p>
            </div>
            <Switch
              size="small"
              checked={automatic}
              disabled={busy}
              onChange={(_, checked) => void save({ jav_description_translation_auto_enabled: checked }, 'auto')}
              slotProps={{ input: { id: 'description-translation-auto', 'aria-label': zh('自动翻译', 'Automatic translation') } }}
            />
          </div>

          <div className="flex items-center justify-between gap-6 px-5 py-4">
            <div>
              <span className="text-sm font-medium text-zinc-700 dark:text-ui-secondary">
                {zh('自动翻译星级', 'Automatic translation rating')}
              </span>
              <p className="mt-1 text-xs leading-5 text-zinc-500 dark:text-ui-faint">
                {zh(
                  `只自动翻译 ${minRating || '任何'} 星及以上的作品简介`,
                  `Only translate synopses rated ${minRating || 'any'} stars or more`
                )}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Rating
                value={minRating}
                max={5}
                disabled={busy}
                onChange={(_, value) => {
                  if (value == null) return
                  void save({ jav_description_translation_min_rating: value }, 'min-rating')
                }}
                size="medium"
                sx={{ color: '#f59e0b' }}
              />
              <span className="text-xs text-zinc-500 dark:text-ui-faint">{minRating || '—'}</span>
            </div>
          </div>

          <div className="px-5 py-4">
            <h4 className="text-sm font-medium text-zinc-700 dark:text-ui-secondary">
              {zh('服务商顺序（上面用完自动换下面）', 'Provider order (top to bottom fallback)')}
            </h4>
            <p className="mt-1 text-xs leading-5 text-zinc-500 dark:text-ui-faint">
              {zh(
                '密钥和模型在下方「服务商配置」里填写；这里只决定先用谁。',
                'Keys and models are configured below; this list only decides who is tried first.'
              )}
            </p>
            <ol className="mt-3 space-y-2">
              {chain.length === 0 ? (
                <li className="rounded-lg border border-dashed border-zinc-200 px-3 py-3 text-xs text-zinc-500 dark:border-ui-border dark:text-ui-faint">
                  {zh('还没有服务商，默认使用当前启用的服务商。', 'No providers yet; the active provider is used.')}
                </li>
              ) : (
                chain.map((id, index) => (
                  <li
                    key={id}
                    className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50/60 px-3 py-2 dark:border-ui-border dark:bg-ui-canvas"
                  >
                    <span className="w-5 shrink-0 text-center text-xs font-medium text-zinc-400 dark:text-ui-faint">
                      {index + 1}
                    </span>
                    {renamingId === id ? (
                      <span className="flex min-w-0 flex-1 items-center gap-1.5">
                        <input
                          autoFocus
                          value={renameValue}
                          maxLength={60}
                          disabled={busy}
                          onChange={(event) => setRenameValue(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') void commitRename(id)
                            if (event.key === 'Escape') setRenamingId('')
                          }}
                          className="min-w-0 flex-1 rounded border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-ui-border dark:bg-ui-surface"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void commitRename(id)}
                          className="rounded bg-ui-primary px-2 py-1 text-xs text-white disabled:opacity-50"
                        >
                          {zh('保存', 'Save')}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setRenamingId('')}
                          className="rounded border border-zinc-300 px-2 py-1 text-xs dark:border-ui-border"
                        >
                          {zh('取消', 'Cancel')}
                        </button>
                      </span>
                    ) : (
                      <span className="min-w-0 flex-1 truncate text-sm text-zinc-800 dark:text-ui-text">
                        {providerName(id)}
                        <span className="ml-2 text-xs text-zinc-500 dark:text-ui-faint">{providerModel(id)}</span>
                      </span>
                    )}
                    <button
                      type="button"
                      aria-label={zh('测试这个服务商', 'Test this provider')}
                      title={zh('用一条样例标题测试这个服务商是否可用', 'Send a sample title to check this provider')}
                      disabled={busy || Boolean(testingId)}
                      onClick={() => void testProvider(id)}
                      className="shrink-0 rounded border border-zinc-300 px-2 py-0.5 text-xs text-zinc-600 hover:bg-zinc-100 disabled:opacity-40 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover"
                    >
                      {testingId === id ? zh('测试中…', 'Testing…') : zh('测试', 'Test')}
                    </button>
                    {testResults[id]?.multi ? (
                      <span className="flex min-w-0 flex-col gap-0.5 text-[11px]">
                        {(testResults[id].rows || []).map((row) => (
                          <span
                            key={row.model}
                            title={row.message}
                            className={`truncate ${row.ok ? 'text-emerald-600 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-300'}`}
                          >
                            {row.ok ? '✓' : '✗'} {row.model}
                            <span className="ml-1 text-zinc-500 dark:text-ui-faint">{row.message}</span>
                          </span>
                        ))}
                      </span>
                    ) : testResults[id] ? (
                      <span
                        title={testResults[id].message}
                        className={`max-w-[16rem] truncate text-[11px] ${testResults[id].ok ? 'text-emerald-600 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-300'}`}
                      >
                        {testResults[id].ok ? '✓ ' : '✗ '}
                        {testResults[id].message}
                      </span>
                    ) : null}
                    {isCustomProvider(id) && renamingId !== id ? (
                      <button
                        type="button"
                        aria-label={zh('改名', 'Rename')}
                        title={zh('修改服务商名称', 'Rename provider')}
                        disabled={busy}
                        onClick={() => startRename(id)}
                        className="rounded p-1 text-zinc-500 hover:bg-zinc-100 disabled:opacity-30 dark:text-ui-faint dark:hover:bg-ui-hover"
                      >
                        <EditRoundedIcon sx={{ fontSize: 16 }} />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      aria-label={zh('上移', 'Move up')}
                      disabled={busy || index === 0}
                      onClick={() => move(index, -1)}
                      className="rounded p-1 text-zinc-500 hover:bg-zinc-100 disabled:opacity-30 dark:text-ui-faint dark:hover:bg-ui-hover"
                    >
                      <ArrowUpwardRoundedIcon sx={{ fontSize: 18 }} />
                    </button>
                    <button
                      type="button"
                      aria-label={zh('下移', 'Move down')}
                      disabled={busy || index === chain.length - 1}
                      onClick={() => move(index, 1)}
                      className="rounded p-1 text-zinc-500 hover:bg-zinc-100 disabled:opacity-30 dark:text-ui-faint dark:hover:bg-ui-hover"
                    >
                      <ArrowDownwardRoundedIcon sx={{ fontSize: 18 }} />
                    </button>
                    <button
                      type="button"
                      aria-label={zh('移除', 'Remove')}
                      disabled={busy}
                      onClick={() => saveChain(chain.filter((item) => item !== id))}
                      className="rounded p-1 text-zinc-500 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 dark:text-ui-faint dark:hover:bg-rose-950"
                    >
                      <DeleteOutlineRoundedIcon sx={{ fontSize: 18 }} />
                    </button>
                  </li>
                ))
              )}
            </ol>
            {available.length > 0 && (
              <div className="mt-3 flex items-center gap-2">
                <select
                  value={pick}
                  disabled={busy}
                  onChange={(event) => setPick(event.target.value)}
                  className="form-field rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm dark:border-ui-border dark:bg-ui-surface"
                >
                  <option value="">{zh('选择要添加的服务商', 'Choose a provider to add')}</option>
                  {available.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name || item.id}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busy || !pick}
                  onClick={() => {
                    if (!pick) return
                    saveChain([...chain, pick])
                    setPick('')
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-700 disabled:opacity-40 dark:border-ui-border dark:bg-ui-surface dark:text-ui-secondary"
                >
                  <AddRoundedIcon sx={{ fontSize: 18 }} />
                  {zh('添加', 'Add')}
                </button>
              </div>
            )}
            {error && (
              <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-300">
                {error}
              </p>
            )}
            {saved && (
              <p role="status" className="mt-2 text-xs text-emerald-600 dark:text-emerald-400">
                {zh('已保存', 'Saved')}
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
