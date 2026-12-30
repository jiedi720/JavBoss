import Tooltip from '@/shared/ui/Tooltip'
import { useState, useRef, useMemo, useEffect } from 'react'
import ExpandLessIcon from '@mui/icons-material/ExpandLess'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import {
  normalizeIdolTagMaxRows,
  countFlexRows,
  normalizeJavTagMaxRows,
} from '@/features/jav/presentation'
import { getIdolDisplayName } from '@/utils/javIdol'
import { isMaleActor } from '@/utils/actorTabs'
import { zh } from '@/utils/i18n'
import { isBlacklistedActress, useActressBlacklist } from '@/features/jav/actressBlacklist'
import { isUserJavTag } from '@/constants/jav'
import { normalizeCoverCropPosition } from '@/features/jav/coverCrop'

export function JavCoverImage({ src, alt, portrait = false, cropPosition }) {
  return (
    <img
      data-jb-cover=""
      src={src}
      alt={alt}
      className={`h-full w-full ${portrait ? 'object-cover object-right' : 'object-contain object-top'}`}
      style={
        portrait
          ? { objectPosition: `${normalizeCoverCropPosition(cropPosition) * 100}% center` }
          : undefined
      }
      loading="lazy"
    />
  )
}

export function TagCollapseToggleButton({
  expanded,
  count,
  title,
  expandedClassName,
  collapsedClassName,
  onToggle,
}) {
  const [tooltipOpen, setTooltipOpen] = useState(false)
  const [activeTooltipTitle, setActiveTooltipTitle] = useState(title)
  const className = expanded ? expandedClassName : collapsedClassName

  const button = (
    <button
      type="button"
      onClick={() => {
        setTooltipOpen(false)
        onToggle?.()
      }}
      aria-label={title}
      className={className}
    >
      {expanded ? (
        <ExpandLessIcon sx={{ fontSize: 15 }} />
      ) : (
        <>
          <span>{count}</span>
          <ExpandMoreIcon sx={{ fontSize: 15 }} />
        </>
      )}
    </button>
  )

  return (
    <Tooltip
      title={activeTooltipTitle}
      open={tooltipOpen}
      onOpen={() => {
        setActiveTooltipTitle(title)
        setTooltipOpen(true)
      }}
      onClose={() => setTooltipOpen(false)}
      TransitionProps={{ timeout: 0 }}
    >
      {button}
    </Tooltip>
  )
}

export function IdolTagList({
  idols: rawIdols,
  maxRows,
  compact = false,
  preferChineseName = false,
  buildIdolFilterHref,
  onIdolClick,
  onFilterLinkClick,
  onIdolHoverStart,
  onIdolHoverEnd,
}) {
  const blockedActresses = useActressBlacklist()
  // Actresses always lead: stable-sort females ahead of males so a mixed cast
  // never renders a male actor before an actress. Sorting is stable, so the
  // existing order inside each gender group is preserved.
  const idols = useMemo(() => {
    if (!Array.isArray(rawIdols)) return []
    return [...rawIdols].sort((a, b) => {
      const aMale = isMaleActor(a?.gender) ? 1 : 0
      const bMale = isMaleActor(b?.gender) ? 1 : 0
      if (aMale !== bMale) return aMale - bMale
      // Busiest male actors lead: they recur across the whole library.
      if (aMale === 1) return (b?.work_count || 0) - (a?.work_count || 0)
      return 0
    })
  }, [rawIdols])
  const tagSizeClassName = compact ? 'px-1.5 py-0.5 text-[11px] leading-4' : 'px-2 py-1 text-xs'
  const gapClassName = compact ? 'gap-0.5' : 'gap-1'
  const toggleSizeClassName = compact
    ? 'h-5 gap-0.5 px-1 text-[10px]'
    : 'h-6 gap-1 px-1.5 text-[11px]'
  const measureRef = useRef(null)
  const [expanded, setExpanded] = useState(false)
  const [overflowing, setOverflowing] = useState(false)
  const [visibleCount, setVisibleCount] = useState(idols.length)
  const rowLimit = normalizeIdolTagMaxRows(maxRows)
  const identity = useMemo(
    () =>
      (idols || [])
        .map(
          (idol) => `${idol?.id || idol?.name || ''}:${getIdolDisplayName(idol, preferChineseName)}`
        )
        .join('|'),
    [idols, preferChineseName]
  )

  useEffect(() => {
    setExpanded(false)
    setVisibleCount(idols.length)
  }, [compact, identity, idols.length, rowLimit])

  useEffect(() => {
    if (rowLimit <= 0) {
      setOverflowing(false)
      setVisibleCount(idols.length)
      return undefined
    }

    const measureList = measureRef.current
    if (!measureList) return undefined

    const measure = () => {
      const containerWidth = measureList.clientWidth
      const tagNodes = Array.from(measureList.querySelectorAll('[data-idol-tag-measure]'))
      const toggleNode = measureList.querySelector('[data-idol-toggle-measure]')

      if (containerWidth <= 0 || tagNodes.length === 0 || !toggleNode) {
        setOverflowing(false)
        setVisibleCount(idols.length)
        return
      }

      const tagWidths = tagNodes.map((node) => node.offsetWidth)
      const toggleWidth = toggleNode.offsetWidth
      const gap = Number.parseFloat(window.getComputedStyle(measureList).columnGap) || 0
      const fullRows = countFlexRows(tagWidths, 0, containerWidth, gap)
      const isOverflowing = fullRows > rowLimit
      setOverflowing(isOverflowing)
      if (!isOverflowing) {
        setVisibleCount(idols.length)
        return
      }

      let low = 0
      let high = tagWidths.length
      let best = 0
      while (low <= high) {
        const mid = Math.floor((low + high) / 2)
        const rows = countFlexRows(tagWidths.slice(0, mid), toggleWidth, containerWidth, gap)
        if (rows <= rowLimit) {
          best = mid
          low = mid + 1
        } else {
          high = mid - 1
        }
      }
      setVisibleCount(best)
    }

    measure()
    const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    resizeObserver?.observe(measureList)
    window.addEventListener('resize', measure)
    return () => {
      resizeObserver?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [compact, identity, idols.length, rowLimit])

  const maleLimit = 2
  const maleIdols = idols.filter((idol) => isMaleActor(idol?.gender))
  const maleCount = maleIdols.length
  // Up to two male actors show at most. Beyond that, only established ones (five
  // or more titles) survive the fold; a cast of unknowns collapses to one.
  let hiddenMales = 0
  if (!expanded && maleCount > 2) {
    const head = maleIdols.slice(0, maleLimit)
    const established = head.filter((idol) => (idol?.work_count || 0) >= 5)
    const keep = established.length > 0 ? established.length : 1
    hiddenMales = Math.max(0, maleCount - keep)
  }
  const byRows = rowLimit > 0 && overflowing
  const showToggle = hiddenMales > 0 || byRows
  const renderedIdols =
    hiddenMales > 0
      ? idols.slice(0, idols.length - hiddenMales)
      : byRows && !expanded
        ? idols.slice(0, visibleCount)
        : idols
  const toggleTitle = expanded
    ? zh('点击收回', 'Click to collapse')
    : hiddenMales > 0
      ? zh(`还有 ${hiddenMales} 位男优，点击展开`, `${hiddenMales} more actors, click to expand`)
      : zh(
          `共 ${idols.length} 位女优，点击展开`,
          `${idols.length} actresses total, click to expand`
        )

  return (
    <div className="relative">
      <div className={`flex min-w-0 flex-1 flex-wrap ${gapClassName}`}>
        {renderedIdols.map((idol) => {
          // Actresses stay purple; male actors get a distinct sky tone so a
          // mixed cast reads apart at a glance.
          const tagColorClassName = isMaleActor(idol?.gender)
            ? 'bg-sky-100 text-sky-700 hover:bg-sky-200 dark:bg-sky-900 dark:text-sky-300 dark:hover:bg-sky-900'
            : 'bg-purple-100 text-purple-700 hover:bg-purple-200 dark:bg-purple-900 dark:text-purple-300 dark:hover:bg-purple-900'
          const blocked =
            isBlacklistedActress(blockedActresses, idol?.name) ||
            isBlacklistedActress(blockedActresses, idol?.chinese_name) ||
            isBlacklistedActress(blockedActresses, idol?.roman_name)
          return (
            <a
              key={idol.id || idol.name}
              href={buildIdolFilterHref(idol)}
              title={blocked ? zh('已拉黑', 'Blacklisted') : undefined}
              className={`relative rounded-full font-medium transition ${tagColorClassName} ${tagSizeClassName} ${
                blocked ? 'line-through decoration-red-500/80 decoration-[1.5px]' : ''
              }`}
              onMouseEnter={(event) => onIdolHoverStart(idol, event)}
              onMouseLeave={onIdolHoverEnd}
              onClick={(event) => onFilterLinkClick(event, () => onIdolClick?.(idol))}
            >
              {getIdolDisplayName(idol, preferChineseName)}
              {idol.age_at_work ? (
                <span
                  className={`pointer-events-none absolute -right-1.5 -top-1.5 z-10 font-serif text-[13px] font-semibold leading-none ${
                    isMaleActor(idol?.gender)
                      ? 'text-sky-600 dark:text-sky-300'
                      : 'text-fuchsia-600 dark:text-fuchsia-300'
                  }`}
                  style={{ textShadow: '0 1px 3px rgba(0, 0, 0, 0.35)' }}
                  title={zh('该作品发行时的年龄', 'Age when the work was released')}
                >
                  {idol.age_at_work}
                </span>
              ) : null}
            </a>
          )
        })}
        {showToggle ? (
          <TagCollapseToggleButton
            expanded={expanded}
            count={hiddenMales > 0 ? hiddenMales : idols.length}
            title={toggleTitle}
            expandedClassName={`inline-flex shrink-0 items-center justify-center rounded border border-gray-300 dark:border-ui-border bg-gray-50 dark:bg-ui-canvas text-gray-600 dark:text-ui-secondary shadow-sm transition hover:border-gray-400 dark:hover:border-ui-faint hover:bg-gray-100 dark:hover:bg-ui-hover ${compact ? 'h-5 w-5' : 'h-6 w-6'}`}
            collapsedClassName={`inline-flex shrink-0 items-center rounded-md border font-semibold shadow-sm transition ${toggleSizeClassName} ${
              hiddenMales > 0
                ? 'border-sky-300 bg-white text-sky-700 hover:border-sky-500 hover:bg-sky-50 dark:border-sky-800 dark:bg-ui-surface dark:text-sky-300 dark:hover:bg-sky-950'
                : 'border-purple-300 bg-white text-purple-700 hover:border-purple-500 hover:bg-purple-50 dark:border-purple-800 dark:bg-ui-surface dark:text-purple-300 dark:hover:bg-purple-950'
            }`}
            onToggle={() => setExpanded((current) => !current)}
          />
        ) : null}
      </div>
      {rowLimit > 0 ? (
        <div
          ref={measureRef}
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 top-0 flex flex-wrap opacity-0 ${gapClassName}`}
        >
          {idols.map((idol) => (
            <span
              key={idol.id || idol.name}
              data-idol-tag-measure
              className={`rounded-full bg-purple-100 font-medium dark:bg-purple-900 ${tagSizeClassName}`}
            >
              {getIdolDisplayName(idol, preferChineseName)}
            </span>
          ))}
          <span
            data-idol-toggle-measure
            className={`inline-flex shrink-0 items-center rounded-md border font-semibold ${toggleSizeClassName}`}
          >
            <span>{idols.length}</span>
            <ExpandMoreIcon sx={{ fontSize: 15 }} />
          </span>
        </div>
      ) : null}
    </div>
  )
}

export function JavTagList({
  tags,
  maxRows,
  compact = false,
  highSaturation = true,
  buildTagFilterHref,
  onTagClick,
  onFilterLinkClick,
}) {
  const tagSizeClassName = compact ? 'px-1.5 py-0.5 text-[11px] leading-4' : 'px-2 py-1 text-xs'
  const gapClassName = compact ? 'gap-0.5' : 'gap-1'
  const toggleSizeClassName = compact
    ? 'h-5 gap-0.5 px-1 text-[10px]'
    : 'h-6 gap-1 px-1.5 text-[11px]'
  const measureRef = useRef(null)
  const [expanded, setExpanded] = useState(false)
  const [overflowing, setOverflowing] = useState(false)
  const [visibleCount, setVisibleCount] = useState(tags.length)
  const rowLimit = normalizeJavTagMaxRows(maxRows)
  const identity = useMemo(
    () => (tags || []).map((tag) => tag?.id || tag?.name || '').join('|'),
    [tags]
  )

  useEffect(() => {
    setExpanded(false)
    setVisibleCount(tags.length)
  }, [compact, identity, tags.length, rowLimit])

  useEffect(() => {
    if (rowLimit <= 0) {
      setOverflowing(false)
      setVisibleCount(tags.length)
      return undefined
    }

    const measureList = measureRef.current
    if (!measureList) return undefined

    const measure = () => {
      const containerWidth = measureList.clientWidth
      const tagNodes = Array.from(measureList.querySelectorAll('[data-jav-tag-measure]'))
      const toggleNode = measureList.querySelector('[data-jav-tag-toggle-measure]')

      if (containerWidth <= 0 || tagNodes.length === 0 || !toggleNode) {
        setOverflowing(false)
        setVisibleCount(tags.length)
        return
      }

      const tagWidths = tagNodes.map((node) => node.offsetWidth)
      const toggleWidth = toggleNode.offsetWidth
      const gap = Number.parseFloat(window.getComputedStyle(measureList).columnGap) || 0
      const fullRows = countFlexRows(tagWidths, 0, containerWidth, gap)
      const isOverflowing = fullRows > rowLimit
      setOverflowing(isOverflowing)
      if (!isOverflowing) {
        setVisibleCount(tags.length)
        return
      }

      let low = 0
      let high = tagWidths.length
      let best = 0
      while (low <= high) {
        const mid = Math.floor((low + high) / 2)
        const rows = countFlexRows(tagWidths.slice(0, mid), toggleWidth, containerWidth, gap)
        if (rows <= rowLimit) {
          best = mid
          low = mid + 1
        } else {
          high = mid - 1
        }
      }
      setVisibleCount(best)
    }

    measure()
    const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    resizeObserver?.observe(measureList)
    window.addEventListener('resize', measure)
    return () => {
      resizeObserver?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [compact, identity, rowLimit, tags.length])

  const showToggle = rowLimit > 0 && overflowing
  const renderedTags = showToggle && !expanded ? tags.slice(0, visibleCount) : tags
  const toggleTitle = expanded
    ? zh('点击收回', 'Click to collapse')
    : zh(`共 ${tags.length} 个标签，点击展开`, `${tags.length} tags total, click to expand`)

  return (
    <div className="relative">
      <div className={`flex min-w-0 flex-1 flex-wrap ${gapClassName}`}>
        {renderedTags.map((tag) => {
          const isUser = isUserJavTag(tag)
          const customColor = String(tag?.color || '').trim()
          const tagClass = isUser
            ? highSaturation
              ? 'bg-emerald-500 text-white hover:bg-emerald-600'
              : 'bg-emerald-200 text-emerald-700 hover:bg-emerald-300 dark:bg-emerald-500 dark:text-white dark:hover:bg-emerald-600'
            : highSaturation
              ? 'bg-orange-500 text-white hover:bg-orange-600'
              : 'bg-orange-200 text-orange-700 hover:bg-orange-300 dark:bg-orange-500 dark:text-white dark:hover:bg-orange-600'
          return (
            <a
              key={`${tag.id || tag.name}-${tag.provider || 0}`}
              href={buildTagFilterHref(tag)}
              className={`rounded-full font-medium transition ${tagClass} ${tagSizeClassName}`}
              style={
                customColor
                  ? { backgroundColor: customColor, color: '#fff', borderColor: customColor }
                  : undefined
              }
              onClick={(event) => onFilterLinkClick(event, () => onTagClick?.(tag))}
            >
              {tag.name}
            </a>
          )
        })}
        {showToggle ? (
          <TagCollapseToggleButton
            expanded={expanded}
            count={tags.length}
            title={toggleTitle}
            expandedClassName={`inline-flex shrink-0 items-center justify-center rounded border border-gray-300 dark:border-ui-border bg-gray-50 dark:bg-ui-canvas text-gray-600 dark:text-ui-secondary shadow-sm transition hover:border-gray-400 dark:hover:border-ui-faint hover:bg-gray-100 dark:hover:bg-ui-hover ${compact ? 'h-5 w-5' : 'h-6 w-6'}`}
            collapsedClassName={`inline-flex shrink-0 items-center rounded-md border border-orange-300 dark:border-orange-800 bg-white dark:bg-ui-surface font-semibold text-orange-700 dark:text-orange-300 shadow-sm transition hover:border-orange-500 hover:bg-orange-50 dark:hover:bg-orange-950 ${toggleSizeClassName}`}
            onToggle={() => setExpanded((current) => !current)}
          />
        ) : null}
      </div>
      {rowLimit > 0 ? (
        <div
          ref={measureRef}
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 top-0 flex flex-wrap opacity-0 ${gapClassName}`}
        >
          {tags.map((tag) => (
            <span
              key={`${tag.id || tag.name}-${tag.provider || 0}`}
              data-jav-tag-measure
              className={`rounded-full font-medium ${tagSizeClassName}`}
            >
              {tag.name}
            </span>
          ))}
          <span
            data-jav-tag-toggle-measure
            className={`inline-flex shrink-0 items-center rounded-md border font-semibold ${toggleSizeClassName}`}
          >
            <span>{tags.length}</span>
            <ExpandMoreIcon sx={{ fontSize: 15 }} />
          </span>
        </div>
      ) : null}
    </div>
  )
}
