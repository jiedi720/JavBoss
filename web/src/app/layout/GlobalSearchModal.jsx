import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import AppModal from '@/shared/ui/AppModal'
import JavHoverCard from '@/features/jav/components/JavHoverCard'
import { IdolCard, getIdolCardLayoutProps } from '@/features/jav/components/JavIdolGrid'
import useJavPreviews from '@/features/jav/hooks/useJavPreviews'
import {
  fetchJavDeletedRecords,
  fetchJavRemovedIdols,
  fetchJavItem,
  fetchJavs,
  fetchJavIdols,
  fetchJavStudios,
  fetchJavSeries,
  fetchJavTags,
} from '@/features/jav/api'
import { zh } from '@/utils/i18n'
import { getErrorMessage } from '@/utils/errors'
import { javTagMatchedAlias, javTagMatchesQuery } from '@/utils/javTag'
import { isBlacklistedActress, useActressBlacklist } from '@/features/jav/actressBlacklist'

const EMPTY = { jav: [], idols: [], studios: [], series: [], tags: [], missing: [], removedIdols: [] }
// Same hover timing and portal semantics as JavHoverCard.
const IDOL_CARD_WIDTH = 220
const IDOL_OPEN_DELAY = 180
const IDOL_CLOSE_DELAY = 420
const IDOL_HOVER_Z = 2200

const Section = ({ title, count, children }) => {
  if (!count) return null
  return (
    <section className="flex flex-col gap-1">
      <h3 className="px-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-ui-faint">
        {title}
        <span className="ml-1 font-normal">{count}</span>
      </h3>
      <div className="flex flex-col">{children}</div>
    </section>
  )
}

const Row = ({ onClick, onMouseEnter, onMouseLeave, children }) => (
  <button
    type="button"
    onClick={onClick}
    onMouseEnter={onMouseEnter}
    onMouseLeave={onMouseLeave}
    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm transition hover:bg-slate-100 dark:hover:bg-ui-hover"
  >
    {children}
  </button>
)

// 全局搜索：一次搜遍 JAV 作品、女优、片商、系列、标签。
export default function GlobalSearchModal({
  open,
  onClose,
  onOpenJav,
  onOpenIdol,
  onOpenStudio,
  onOpenSeries,
  onOpenTag,
  cardActions = {},
}) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState(EMPTY)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef(null)
  const tagsRef = useRef(null)
  const idolOpenTimerRef = useRef(null)
  const idolCloseTimerRef = useRef(null)
  const hoverIdolIdRef = useRef(null)
  const idolAnchorRef = useRef(null)
  const idolCardRef = useRef(null)
  const blockedActresses = useActressBlacklist()
  const { loadIdolPreview } = useJavPreviews()
  const { coverAspectPercent } = getIdolCardLayoutProps()
  const [previewIdol, setPreviewIdol] = useState(null)
  const [idolHoverPos, setIdolHoverPos] = useState(null)

  const clearIdolTimers = useCallback(() => {
    if (idolOpenTimerRef.current != null) {
      window.clearTimeout(idolOpenTimerRef.current)
      idolOpenTimerRef.current = null
    }
    if (idolCloseTimerRef.current != null) {
      window.clearTimeout(idolCloseTimerRef.current)
      idolCloseTimerRef.current = null
    }
  }, [])

  const clearIdolHover = useCallback(() => {
    clearIdolTimers()
    hoverIdolIdRef.current = null
    idolAnchorRef.current = null
    idolCardRef.current = null
    setPreviewIdol(null)
    setIdolHoverPos(null)
  }, [clearIdolTimers])

  // Same 420ms close delay + :hover guard as JavHoverCard so the pointer can
  // travel from the name onto the floating card without it vanishing.
  const scheduleIdolHoverClose = useCallback(() => {
    clearIdolTimers()
    idolCloseTimerRef.current = window.setTimeout(() => {
      idolCloseTimerRef.current = null
      if (idolCardRef.current?.matches(':hover') || idolAnchorRef.current?.matches(':hover')) return
      if (document.querySelector('[data-idol-links-open="true"]')) return
      hoverIdolIdRef.current = null
      idolAnchorRef.current = null
      setPreviewIdol(null)
      setIdolHoverPos(null)
    }, IDOL_CLOSE_DELAY)
  }, [clearIdolTimers])

  const handleCardEnter = useCallback(() => {
    clearIdolTimers()
  }, [clearIdolTimers])

  // Anchor to the actual name text glyphs once on mouseenter (same geometry as
  // JavHoverCard), with the same 180ms open delay and preview pipeline.
  const handleIdolHoverStart = useCallback(
    (item, event, fallbackCoverCode = '') => {
      clearIdolTimers()
      const idolId = Number(item?.id)
      hoverIdolIdRef.current = idolId
      idolAnchorRef.current = event?.currentTarget || null
      const seed = {
        id: idolId,
        name: item?.name,
        gender: item?.gender,
        cover_code: item?.cover_code || fallbackCoverCode || '',
      }
      const anchor = event?.currentTarget?.querySelector('[data-idol-name]') || event?.currentTarget
      let rect = anchor?.getBoundingClientRect()
      if (anchor?.firstChild) {
        try {
          const range = document.createRange()
          range.selectNodeContents(anchor)
          const textRect = range.getBoundingClientRect()
          if (textRect.width > 0) rect = textRect
        } catch {
          // Fall back to the element rect.
        }
      }
      let pos = null
      if (rect) {
        let left = rect.right + 12
        if (left + IDOL_CARD_WIDTH > window.innerWidth - 8) {
          left = Math.max(8, rect.left - IDOL_CARD_WIDTH - 12)
        }
        const top = Math.max(8, Math.min(window.innerHeight - 420, rect.top))
        pos = { left, top }
      }
      idolOpenTimerRef.current = window.setTimeout(() => {
        idolOpenTimerRef.current = null
        if (hoverIdolIdRef.current !== idolId) return
        setPreviewIdol(seed)
        if (pos) setIdolHoverPos(pos)
        void loadIdolPreview({ id: idolId, name: item?.name, gender: item?.gender })
          .then((loaded) => {
            if (!loaded || hoverIdolIdRef.current !== idolId) return
            setPreviewIdol((current) => {
              if (!current || current.id !== idolId) return current
              return {
                ...current,
                ...loaded,
                cover_code: loaded?.cover_code || current.cover_code,
              }
            })
          })
          .catch(() => {
            // Keep the seeded card on failure.
          })
      }, IDOL_OPEN_DELAY)
    },
    [clearIdolTimers, loadIdolPreview]
  )

  useEffect(() => () => clearIdolHover(), [clearIdolHover])

  useEffect(() => {
    if (!previewIdol || !idolHoverPos) return undefined
    const close = () => clearIdolHover()
    window.addEventListener('scroll', close, { passive: true, capture: true })
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('scroll', close, { capture: true })
      window.removeEventListener('resize', close)
    }
  }, [previewIdol, idolHoverPos, clearIdolHover])

  useEffect(() => {
    if (!open) return undefined
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose?.()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  useEffect(() => {
    if (!open) return
    clearIdolHover()
    setQuery('')
    setResults(EMPTY)
    setError('')
    const timer = window.setTimeout(() => inputRef.current?.focus(), 80)
    return () => window.clearTimeout(timer)
  }, [clearIdolHover, open])

  useEffect(() => {
    if (!open) return undefined
    const term = query.trim()
    if (!term) {
      setResults(EMPTY)
      setLoading(false)
      return undefined
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      setLoading(true)
      setError('')
      const loadTags = async () => {
        if (!tagsRef.current) {
          tagsRef.current = fetchJavTags().catch(() => [])
        }
        const tags = await tagsRef.current
        const lower = term.toLowerCase()
        return (Array.isArray(tags) ? tags : [])
          .filter((tag) => javTagMatchesQuery(tag, lower))
          .slice(0, 8)
          .map((tag) => ({ ...tag, matched_alias: javTagMatchedAlias(tag, lower) }))
      }
      Promise.all([
        fetchJavs({ limit: 8, search: term }),
        fetchJavIdols({ limit: 8, search: term, soloOnly: false }),
        fetchJavStudios({ limit: 6, search: term }),
        fetchJavSeries({ limit: 6, search: term }),
        loadTags(),
        fetchJavDeletedRecords({ search: term, limit: 20 }).catch(() => []),
        fetchJavRemovedIdols({ search: term, limit: 8 }).catch(() => []),
      ])
        .then(([jav, idols, studios, series, tags, missing, removedIdols]) => {
          if (cancelled) return
          setResults({
            jav: Array.isArray(jav?.items) ? jav.items : [],
            idols: Array.isArray(idols?.items) ? idols.items : [],
            studios: Array.isArray(studios?.items) ? studios.items : [],
            series: Array.isArray(series?.items) ? series.items : [],
            tags: Array.isArray(tags) ? tags : [],
            missing: Array.isArray(missing) ? missing : [],
            removedIdols: Array.isArray(removedIdols) ? removedIdols : [],
          })
        })
        .catch((err) => {
          if (!cancelled) setError(getErrorMessage(err))
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 240)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [open, query])

  const total = useMemo(
    () =>
      results.jav.length +
      results.idols.length +
      results.studios.length +
      results.series.length +
      results.tags.length +
      results.missing.length +
      results.removedIdols.length,
    [results]
  )

  const removedCoverCodeFor = (name) => {
    const needle = String(name || '').trim()
    if (!needle) return ''
    const hit = results.missing.find(
      (row) =>
        String(row.actresses || '').includes(needle) ||
        String(row.zh_title || row.title || '').includes(needle)
    )
    return hit?.code || ''
  }

  const pick = (handler) => (payload) => {
    onClose?.()
    handler?.(payload)
  }

  return (
    <AppModal
      open={open}
      onClose={onClose}
      ariaLabel={zh('全局搜索', 'Global search')}
      contentClassName="flex max-h-[80vh] w-full max-w-[720px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-ui-border dark:bg-ui-surface"
    >
      <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2 dark:border-ui-border">
        <SearchRoundedIcon fontSize="small" className="text-slate-400 dark:text-ui-faint" />
        <span className="relative flex min-w-0 flex-1 items-center">
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={zh('搜索番号、标题、女优、片商、系列、标签、已删文件的记录…', 'Search codes, titles, actresses, studios, series, tags, removed titles…')}
            className="min-w-0 flex-1 bg-transparent pr-7 text-sm outline-none placeholder:text-slate-400 dark:text-ui-text"
          />
          {query ? (
            <button
              type="button"
              aria-label={zh('清空搜索', 'Clear search')}
              onClick={() => setQuery('')}
              className="absolute right-1 flex h-5 w-5 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-200 hover:text-slate-600 dark:hover:bg-ui-hover dark:hover:text-ui-text"
            >
              <CloseRoundedIcon sx={{ fontSize: 14 }} />
            </button>
          ) : null}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label={zh('关闭', 'Close')}
          title={zh('关闭（也可以按 Esc）', 'Close (or press Esc)')}
          className="rounded px-2 py-1 text-xs text-slate-400 hover:bg-slate-100 dark:text-ui-faint dark:hover:bg-ui-hover"
        >
          {zh('关闭', 'Close')}
        </button>
      </div>

      <div className="flex min-h-[160px] flex-col gap-3 overflow-y-auto p-2">
        {error ? <p className="px-2 py-3 text-xs text-rose-600 dark:text-rose-300">{error}</p> : null}
        {!query.trim() ? (
          <p className="px-2 py-6 text-center text-xs text-slate-400 dark:text-ui-faint">
            {zh(
            '输入关键词，搜遍 JAV 作品、女优、片商、系列、标签，以及文件已删除的历史记录',
            'Search every JAV, actress, studio, series, tag and removed-title record'
          )}
          </p>
        ) : null}
        {query.trim() && !loading && total === 0 && !error ? (
          <p className="px-2 py-6 text-center text-xs text-slate-400 dark:text-ui-faint">
            {zh('没有匹配结果', 'No matches')}
          </p>
        ) : null}

        <Section title={zh('作品', 'Titles')} count={results.jav.length}>
          {results.jav.map((item) => (
            <Row key={`jav-${item.id}`} onClick={() => pick(onOpenJav)(item)}>
              <img
                src={`/jav/${encodeURIComponent(item.code || '')}/cover`}
                alt=""
                className="h-8 w-12 shrink-0 rounded bg-slate-100 object-cover dark:bg-ui-muted"
                onError={(event) => {
                  event.currentTarget.style.visibility = 'hidden'
                }}
              />
              <JavHoverCard
                javId={item.id}
                code={item.code}
                onOpenItem={pick(onOpenJav)}
                onOpenIdol={pick(onOpenIdol)}
                onOpenStudio={pick(onOpenStudio)}
                onOpenSeries={pick(onOpenSeries)}
                onOpenTag={pick(onOpenTag)}
                cardActions={cardActions}
                zIndex={1400}
                className="shrink-0 text-xs font-semibold text-slate-800 dark:text-ui-text"
              >
                {item.code}
              </JavHoverCard>
              <span className="min-w-0 flex-1 truncate text-xs text-slate-500 dark:text-ui-faint">
                {item.zh_title || item.title || ''}
              </span>
            </Row>
          ))}
        </Section>

        <Section title={zh('女优', 'Idols')} count={results.idols.length}>
          {results.idols.map((item) => {
            const blacklisted =
              isBlacklistedActress(blockedActresses, item.name) ||
              isBlacklistedActress(blockedActresses, item.chinese_name)
            return (
              <Row
                key={`idol-${item.id}`}
                onClick={() => pick(onOpenIdol)(item)}
                onMouseEnter={(event) => handleIdolHoverStart(item, event, removedCoverCodeFor(item.name))}
                onMouseLeave={scheduleIdolHoverClose}
              >
                <span className="w-10 shrink-0 text-[11px] text-slate-400 dark:text-ui-faint">
                  {item.gender === 'male' ? zh('男优', 'Actor') : zh('女优', 'Idol')}
                </span>
                <span
                  data-idol-name="true"
                  className={`min-w-0 flex-1 truncate text-xs text-slate-800 dark:text-ui-text ${
                    blacklisted ? 'line-through decoration-red-500 decoration-[1.5px]' : ''
                  }`}
                >
                  {item.name}
                </span>
                <span className="shrink-0 text-[11px] text-slate-400 dark:text-ui-faint">
                  {item.work_count ? zh(`${item.work_count} 部`, `${item.work_count}`) : ''}
                </span>
              </Row>
            )
          })}
        </Section>

        <Section title={zh('已删/已拉黑女优', 'Removed idols')} count={results.removedIdols.length}>
          {results.removedIdols.map((item) => (
            <Row
              key={`removed-idol-${item.id}`}
              onClick={() => pick(onOpenIdol)(item)}
              onMouseEnter={(event) => handleIdolHoverStart(item, event, removedCoverCodeFor(item.name))}
              onMouseLeave={scheduleIdolHoverClose}
            >
              <span className="w-10 shrink-0 text-[11px] text-slate-400 dark:text-ui-faint">
                {item.gender === 'male' ? zh('男优', 'Actor') : zh('女优', 'Idol')}
              </span>
              <span
                data-idol-name="true"
                className="min-w-0 flex-1 truncate text-xs text-slate-800 line-through decoration-red-500 decoration-[1.5px] dark:text-ui-text"
              >
                {item.name}
              </span>
              <span className="shrink-0 text-[11px] text-slate-400 dark:text-ui-faint">
                {item.removed_count ? zh(`${item.removed_count} 部已删`, `${item.removed_count} removed`) : ''}
              </span>
            </Row>
          ))}
        </Section>

        <Section title={zh('片商', 'Studios')} count={results.studios.length}>
          {results.studios.map((item) => (
            <Row key={`studio-${item.id}`} onClick={() => pick(onOpenStudio)(item)}>
              <span className="min-w-0 flex-1 truncate text-xs text-slate-800 dark:text-ui-text">{item.name}</span>
              <span className="shrink-0 text-[11px] text-slate-400 dark:text-ui-faint">
                {item.jav_count ? zh(`${item.jav_count} 部`, `${item.jav_count}`) : ''}
              </span>
            </Row>
          ))}
        </Section>

        <Section title={zh('系列', 'Series')} count={results.series.length}>
          {results.series.map((item) => (
            <Row key={`series-${item.id}`} onClick={() => pick(onOpenSeries)(item)}>
              <span className="min-w-0 flex-1 truncate text-xs text-slate-800 dark:text-ui-text">{item.name}</span>
              <span className="shrink-0 text-[11px] text-slate-400 dark:text-ui-faint">
                {item.jav_count ? zh(`${item.jav_count} 部`, `${item.jav_count}`) : ''}
              </span>
            </Row>
          ))}
        </Section>

        <Section title={zh('标签', 'Tags')} count={results.tags.length}>
          {results.tags.map((item) => (
            <Row key={`tag-${item.id}`} onClick={() => pick(onOpenTag)(item)}>
              <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                <span className="truncate text-xs text-slate-800 dark:text-ui-text">{item.name}</span>
                {item.matched_alias ? (
                  <span className="shrink-0 truncate text-[10px] text-slate-400 dark:text-ui-faint">
                    {zh(`含「${item.matched_alias}」`, `incl. “${item.matched_alias}”`)}
                  </span>
                ) : null}
              </span>
              <span className="shrink-0 text-[11px] text-slate-400 dark:text-ui-faint">
                {item.count ? zh(`${item.count} 部`, `${item.count}`) : ''}
              </span>
            </Row>
          ))}
        </Section>

        <Section title={zh('已删文件的记录', 'Removed titles')} count={results.missing.length}>
          {results.missing.map((item) => {
            // 1★ 清理进 Trash 的作品，或含黑名单女优的拉黑作品，都划红线；
            // 其余只是视频文件缺失的，用黄色字体提示。
            const hasBlockedActress = String(item.actresses || '')
              .split('、')
              .some((name) => isBlacklistedActress(blockedActresses, name))
            const blacklisted = Number(item?.favorite_rating) === 1 || hasBlockedActress
            const missingStyle = blacklisted
              ? 'line-through decoration-red-500/80 decoration-[1.5px]'
              : 'text-amber-600 dark:text-amber-300'
            const codeColorClass = blacklisted ? 'text-slate-700 dark:text-ui-text' : ''
            const titleColorClass = blacklisted ? 'text-slate-400 dark:text-ui-faint' : ''
            return (
              <Row
                key={`missing-${item.id}`}
                onClick={() => {
                  // The row only carries search fields; the detail modal skips its own
                  // request whenever it is handed an item, so fetch the full record
                  // first or it renders without actresses, studio and tags.
                  onClose?.()
                  fetchJavItem(item.id)
                    .then((full) => onOpenJav?.(full || item))
                    .catch(() => onOpenJav?.(item))
                }}
              >
                <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                  <JavHoverCard
                    javId={item.id}
                    code={item.code}
                    onOpenItem={pick(onOpenJav)}
                    onOpenIdol={pick(onOpenIdol)}
                    onOpenStudio={pick(onOpenStudio)}
                    onOpenSeries={pick(onOpenSeries)}
                    onOpenTag={pick(onOpenTag)}
                    cardActions={cardActions}
                    zIndex={1400}
                    className={`shrink-0 text-xs font-medium ${codeColorClass} ${missingStyle}`}
                  >
                    {item.code}
                  </JavHoverCard>
                  <span className={`truncate text-[11px] ${titleColorClass} ${missingStyle}`}>
                    {item.zh_title || item.title}
                  </span>
                </span>
                <span className="shrink-0 text-[11px] text-slate-400 dark:text-ui-faint">
                  {item.favorite_rating ? zh(`${item.favorite_rating} 星`, `${item.favorite_rating}★`) : ''}
                </span>
              </Row>
            )
          })}
        </Section>
      </div>

      {previewIdol && idolHoverPos
        ? createPortal(
            <div
              ref={idolCardRef}
              data-global-idol-hover="true"
              style={{
                position: 'fixed',
                left: idolHoverPos.left,
                top: idolHoverPos.top,
                width: IDOL_CARD_WIDTH,
                zIndex: IDOL_HOVER_Z,
                pointerEvents: 'auto',
              }}
              onMouseEnter={handleCardEnter}
              onMouseLeave={scheduleIdolHoverClose}
            >
              <IdolCard
                item={previewIdol}
                coverAspectPercent={coverAspectPercent}
                showWorkCount
                onSelectIdol={(idol) => pick(onOpenIdol)(idol)}
              />
            </div>,
            document.body
          )
        : null}
    </AppModal>
  )
}
