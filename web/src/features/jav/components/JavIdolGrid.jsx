import { useEffect, useMemo, useState } from 'react'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import EditRoundedIcon from '@mui/icons-material/EditRounded'
import LinkRoundedIcon from '@mui/icons-material/LinkRounded'
import PhotoCameraRoundedIcon from '@mui/icons-material/PhotoCameraRounded'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'
import StarBorderRoundedIcon from '@mui/icons-material/StarBorderRounded'
import StarRoundedIcon from '@mui/icons-material/StarRounded'
import {
  fetchJavActressProfile,
  fetchJavIdolOptions,
  mergeJavIdols,
  updateJavIdol,
} from '@/features/jav/api'
import { actorGenderOf, actorTerms } from '@/utils/actorTabs'
import AppModal from '@/shared/ui/AppModal'
import Tooltip from '@/shared/ui/Tooltip'
import CopyInlineButton from '@/features/jav/CopyInlineButton'
import {
  IDOL_COVER_DEFAULT_CROP_LEFT,
  IDOL_COVER_DEFAULT_CROP_TOP_RATIO,
  IDOL_COVER_VISIBLE_RATIO,
  normalizeIdolCoverCropLeft,
  normalizeIdolCoverCropTop,
} from '@/features/jav/components/JavIdolCoverModal'
import JavIdolCoverEditor from '@/features/jav/components/JavIdolCoverEditor'
import { getIdolDisplayNames } from '@/utils/javIdol'
import { openJavDBWithAssist } from '@/utils/javdb'
import { zh } from '@/utils/i18n'
import { getErrorMessage } from '@/utils/errors'
import { isBlacklistedActress, useActressBlacklist } from '@/features/jav/actressBlacklist'
import { handleGlassPointerLeave, handleGlassPointerMove } from '@/utils/glassPointer'

export { getIdolDisplayName, getIdolDisplayNames } from '@/utils/javIdol'

const RIGHT_PORTION = IDOL_COVER_VISIBLE_RATIO
const IDOL_COVER_SOURCE_WIDTH = 800
const IDOL_COVER_SOURCE_HEIGHT = 538
// Fixed width/height of the card cover frame (portrait slice of a work cover).
const COVER_FRAME_ASPECT = (IDOL_COVER_SOURCE_WIDTH * RIGHT_PORTION) / IDOL_COVER_SOURCE_HEIGHT
// Vertical anchor: portraits keep more of the head instead of a dead-centre crop.
const COVER_POSITION_Y = 30

export function getIdolCardLayoutProps() {
  const visibleRatio = Math.min(Math.max(RIGHT_PORTION, 0.01), 1)
  const bgWidthPercent = (1 / visibleRatio) * 100
  const coverAspectPercent =
    (IDOL_COVER_SOURCE_HEIGHT / (IDOL_COVER_SOURCE_WIDTH * visibleRatio)) * 100

  return { bgWidthPercent, coverAspectPercent }
}

// External lookup links shown on the cover, matching the JAV card's chain
// button + hover-revealed icon row. JavDB keeps its assisted open flow; the
// other four sites open directly in a new tab.
export function buildIdolExternalLinks(item, gender) {
  const searchName = String(item?.name || '').trim()
  if (!searchName) return []
  const encodedName = encodeURIComponent(searchName)
  const isMale = String(gender || item?.gender || '').trim().toLowerCase() === 'male'

  // AV Wiki and Minnano AV both open their name-search pages. The %s
  // placeholder maps to the idol's Japanese name (URL-encoded); the query
  // strings are kept exactly as specified, including the literal "+Go+".
  const minnanoURL = `https://www.minnano-av.com/search_result.php?search_scope=actress&search_word=${encodedName}&search=+Go+`
  const avwikiURL = `https://av-wiki.net/?s=${encodedName}&post_type=product`

  const avdanyuLink = {
    key: 'avdanyuwiki',
    name: 'avdanyuwiki',
    href: `https://avdanyuwiki.com/?s=${encodedName}`,
    icon: '/ico/avdanyuwiki.png',
  }

  const javdbLink = {
    key: 'javdb',
    name: 'JavDB',
    href: `https://javdb.com/search?f=actor&q=${encodedName}`,
    icon: '/ico/javdb.png',
    assisted: true,
  }

  const avbaseLink = {
    key: 'avbase',
    name: 'AVBase',
    href: `https://www.avbase.net/talents/${encodedName}`,
    icon: '/ico/avbase.png',
  }

  const wikipediaLink = {
    key: 'wikipedia',
    name: '维基百科',
    href: `https://ja.wikipedia.org/wiki/${encodedName}`,
    icon: '/ico/wikipedia.png',
    newRow: true,
  }

  const googleLink = {
    key: 'google',
    name: 'Google',
    href: `https://www.google.com/search?q=${encodedName}`,
    icon: '/ico/google.svg',
    newRow: true,
  }

  const avcheckerLink = {
    key: 'avchecker',
    name: 'AV共演チェッカー',
    href: `https://av-checker.com/?s=${encodedName}`,
    icon: '/ico/avchecker.svg',
    newRow: true,
  }

  // Male actors: avdanyuwiki first (it states the male cast), then JavDB, then
  // AVBase — the order the profile lookups are meant to run in.
  if (isMale) {
    return [
      javdbLink,
      avbaseLink,
      avdanyuLink,
      {
        key: 'avwiki',
        name: 'AV Wiki',
        href: avwikiURL,
        icon: '/ico/avwiki.png',
      },
      {
        key: 'njavtv',
        name: 'nJavTV',
        href: `https://njavtv.com/ja/search/${encodedName}`,
        icon: '/ico/njavtv.png',
      },
      wikipediaLink,
      googleLink,
      avcheckerLink,
    ]
  }

  const mteamLink = {
    key: 'mteam',
    name: 'M-Team',
    href: `https://kp.m-team.cc/browse/adult?keyword=${encodedName}`,
    icon: '/ico/mteam-mark.svg',
    newRow: true,
  }

  const ltxlibLink = {
    key: 'ltxlib',
    name: 'ltxlib',
    href: `https://ltxlib.dpdns.org/?q=${encodedName}`,
    icon: '/ico/ltxlib.svg?v=2',
    newRow: true,
  }

  return [
    javdbLink,
    avdanyuLink,
    {
      key: 'avwiki',
      name: 'AV Wiki',
      href: avwikiURL,
      icon: '/ico/avwiki.png',
    },
    {
      key: 'minnano',
      name: 'Minnano AV',
      href: minnanoURL,
      icon: '/ico/minnano.png',
    },
    avbaseLink,
    {
      key: 'njavtv',
      name: 'nJavTV',
      href: `https://njavtv.com/ja/search/${encodedName}`,
      icon: '/ico/njavtv.png',
    },
    wikipediaLink,
    googleLink,
    avcheckerLink,
    ltxlibLink,
    mteamLink,
  ]
}

export default function JavIdolGrid({
  gender = 'female',
  items,
  onSelectIdol,
  onOpenFavorites,
  buildIdolUrl,
  preferChineseName = false,
  onMerged,
}) {
  const { coverAspectPercent } = getIdolCardLayoutProps()
  const terms = actorTerms(gender)
  const [coverEditorItem, setCoverEditorItem] = useState(null)
  const [editItem, setEditItem] = useState(null)
  const [coverOverrides, setCoverOverrides] = useState(() => new Map())
  const displayItems = useMemo(() => {
    if (!Array.isArray(items)) return []
    return items.map((item) => {
      const id = Number(item?.id)
      const override = Number.isFinite(id) ? coverOverrides.get(id) : null
      return override ? { ...item, ...override } : item
    })
  }, [coverOverrides, items])

  const hasItems = displayItems.length > 0
  if (!hasItems) {
    return (
      <div className="flex min-h-[200px] items-center justify-center rounded border border-dashed border-gray-200 text-gray-500 dark:border-ui-border dark:text-ui-faint">
        {zh(`暂无${terms.zhNoun}数据`, `No ${terms.enSingular} data`)}
      </div>
    )
  }

  return (
    <>
      <div
        className="grid gap-3 bg-white dark:bg-ui-surface"
        style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(11rem, 1fr))' }}
      >
        {displayItems.map((item) => (
          <IdolCard
            key={item.id || item.name}
            item={item}
            gender={gender}
            onSelectIdol={onSelectIdol}
            onOpenFavorites={onOpenFavorites}
            onOpenCoverEditor={setCoverEditorItem}
            onOpenEditor={setEditItem}
            href={buildIdolUrl?.(item)}
            coverAspectPercent={coverAspectPercent}
            preferChineseName={preferChineseName}
          />
        ))}
      </div>
      <JavIdolCoverEditor
        key={`cover-${coverEditorItem?.id || 'closed'}`}
        open={Boolean(coverEditorItem)}
        item={coverEditorItem}
        gender={gender}
        preferChineseName={preferChineseName}
        onClose={() => setCoverEditorItem(null)}
        onSaved={(updated) => {
          const id = Number(updated?.id)
          if (!Number.isFinite(id) || id <= 0) return
          setCoverOverrides((current) => {
            const next = new Map(current)
            // Bust the cover URL cache so the freshly uploaded/downloaded image
            // shows up immediately instead of the previous cached file.
            next.set(id, { ...updated, _coverVersion: Date.now() })
            return next
          })
        }}
      />
      <JavIdolEditModal
        key={`edit-${editItem?.id || 'closed'}`}
        open={Boolean(editItem)}
        item={editItem}
        gender={gender}
        preferChineseName={preferChineseName}
        onClose={() => setEditItem(null)}
        onSaved={(updated) => {
          const id = Number(updated?.id)
          if (!Number.isFinite(id) || id <= 0) return
          setCoverOverrides((current) => {
            const next = new Map(current)
            next.set(id, updated)
            return next
          })
          setEditItem(updated)
        }}
        onMerged={(updated) => {
          setEditItem(null)
          onMerged?.(updated)
        }}
      />
    </>
  )
}

export function IdolCard({
  gender = 'female',
  item,
  onSelectIdol,
  onOpenFavorites,
  onOpenCoverEditor,
  onOpenEditor,
  href,
  coverAspectPercent,
  showWorkCount = true,
  preferChineseName = false,
}) {
  const terms = actorTerms(gender)
  const coverCode = String(item?.cover_code || '').trim()
  const coverVersion = Number(item?._coverVersion) || 0
  const cover = coverCode
    ? `/jav/${encodeURIComponent(coverCode)}/cover${coverVersion ? `?v=${coverVersion}` : ''}`
    : null
  const coverCropLeft = normalizeIdolCoverCropLeft(
    item?.cover_crop_left ?? IDOL_COVER_DEFAULT_CROP_LEFT
  )
  const coverCropTop = normalizeIdolCoverCropTop(item?.cover_crop_top)
  const [coverImageSize, setCoverImageSize] = useState(null)
  const [linksOpen, setLinksOpen] = useState(false)
  const workCount = item?.work_count || 0
  const favoriteCount = Number(item?.favorite_count) || 0
  const aliases = Array.isArray(item?.aliases) ? item.aliases : []
  const birthDate = formatBirthDateWithAge(item?.birth_date, item?.first_work_unix, item?.last_work_unix)
  const birthDisplay = buildBirthDisplay(
    item?.birth_date,
    item?.first_work_unix,
    item?.last_work_unix,
    item?.gender,
    item?.retire_age
  )
  const retired = Number(item?.retire_age) > 0
  const height = typeof item?.height_cm === 'number' ? `${item.height_cm}cm` : ''
  const bwh = formatBwh(item)
  const bwhDisplay = formatBwhDisplay(bwh)
  const cup = formatCup(item?.cup)
  const javDBSearchName = String(item?.name || '').trim()
  const javDBSearchURL = javDBSearchName
    ? `https://javdb.com/search?f=actor&q=${encodeURIComponent(javDBSearchName)}`
    : ''
  const { primaryName, secondaryName } = getIdolDisplayNames(item, preferChineseName)
  const originalName = String(item?.name || '').trim()
  const primaryIsOriginal = Boolean(originalName) && primaryName === originalName
  const blockedActresses = useActressBlacklist()
  const blacklisted = [item?.name, item?.chinese_name, ...aliases].some((name) =>
    isBlacklistedActress(blockedActresses, name)
  )
  const metaRows = buildMetaRows({ birthDate, birthDisplay, height, bwh, bwhDisplay, cup, aliases })
  const canOpenJavDB = Boolean(javDBSearchURL)
  const idolExternalLinks = buildIdolExternalLinks(item, gender)
  const hasCoverImageSize =
    coverImageSize?.src === cover &&
    Number.isFinite(coverImageSize.width) &&
    Number.isFinite(coverImageSize.height) &&
    coverImageSize.width > 0 &&
    coverImageSize.height > 0
  // The card frame keeps one fixed portrait aspect, so any cover that does not
  // match it is cropped instead of letterboxed: object-fit: cover fills the
  // frame and object-position decides which slice is visible.
  const coverImageAspect = hasCoverImageSize
    ? coverImageSize.width / coverImageSize.height
    : COVER_FRAME_ASPECT / IDOL_COVER_VISIBLE_RATIO
  const coverVisibleWidth = Math.min(1, COVER_FRAME_ASPECT / coverImageAspect)
  const coverPositionX =
    coverVisibleWidth >= 0.999
      ? 50
      : Math.min(100, Math.max(0, (coverCropLeft / (1 - coverVisibleWidth)) * 100))
  // Tall covers: the vertical slice is chosen by hand in the cover editor. An
  // image that already fits the frame keeps the default anchor.
  const coverVisibleHeight = Math.min(1, coverImageAspect / COVER_FRAME_ASPECT)
  const coverMaxCropTop = Math.max(0, 1 - coverVisibleHeight)
  const coverPositionY =
    coverMaxCropTop > 0.005
      ? Math.min(
          100,
          Math.max(
            0,
            ((coverCropTop ?? coverMaxCropTop * IDOL_COVER_DEFAULT_CROP_TOP_RATIO) /
              coverMaxCropTop) *
              100
          )
        )
      : COVER_POSITION_Y

  useEffect(() => {
    setCoverImageSize(null)
    if (!cover) return undefined

    let cancelled = false
    const img = new Image()
    img.onload = () => {
      if (cancelled) return
      setCoverImageSize({ src: cover, width: img.naturalWidth, height: img.naturalHeight })
    }
    img.onerror = () => {
      if (cancelled) return
      setCoverImageSize(null)
    }
    img.src = cover
    return () => {
      cancelled = true
      img.onload = null
      img.onerror = null
    }
  }, [cover])

  const handleClick = (e) => {
    const selection = window.getSelection?.()
    if (selection && String(selection).trim() !== '') {
      e.preventDefault()
      return
    }
    const isModified = e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0
    if (isModified) {
      return
    }
    e.preventDefault()
    onSelectIdol?.(item)
  }

  const handleOpenJavDB = (event) => {
    event.preventDefault()
    event.stopPropagation()
    if (!canOpenJavDB) return
    openJavDBWithAssist(javDBSearchURL, {
      target: 'idol',
      code: coverCode,
      name: javDBSearchName,
    })
  }

  const handleOpenExternalLink = (event, site) => {
    event.preventDefault()
    event.stopPropagation()
    if (site.assisted) {
      handleOpenJavDB(event)
      return
    }
    window.open(site.href, '_blank', 'noopener,noreferrer')
  }

  const handleOpenFavorites = (event) => {
    event.preventDefault()
    event.stopPropagation()
    onOpenFavorites?.(item)
  }

  const handleOpenCoverEditor = (event) => {
    event.preventDefault()
    event.stopPropagation()
    onOpenCoverEditor?.(item)
  }

  const handleOpenEditor = (event) => {
    event.preventDefault()
    event.stopPropagation()
    onOpenEditor?.(item)
  }

  return (
    <a
      href={href || '#'}
      className={`card-glow card-hover-scope ${favoriteCount > 0 ? 'idol-card-glass' : ''} group flex cursor-pointer flex-col overflow-hidden rounded-lg border bg-white shadow-sm transition hover:shadow-lg dark:bg-ui-surface ${
        retired ? 'border-2' : ''
      }`}
      style={retired ? { borderColor: '#d51c44' } : undefined}
      draggable={false}
      onClick={handleClick}
      onKeyDown={(e) => {
        if (e.key === ' ') {
          e.preventDefault()
          onSelectIdol?.(item)
        }
      }}
    >
      <div
        className="relative w-full overflow-hidden bg-gray-100 dark:bg-ui-muted"
        style={{ paddingTop: `${coverAspectPercent}%` }} // 固定纵横比，图片多出的部分裁掉，避免黑边
      >
        {cover ? (
          <img
            data-jb-cover="crop"
            src={cover}
            alt={primaryName}
            className="absolute inset-0 h-full w-full select-none object-cover"
            style={{ objectPosition: `${coverPositionX}% ${coverPositionY}%` }}
            draggable={false}
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-gray-100 to-gray-200 px-3 text-center text-lg font-semibold text-gray-600 dark:from-ui-muted dark:to-ui-hover dark:text-ui-secondary">
            {primaryName}
          </div>
        )}
        {showWorkCount && (
          <div className="absolute left-2 top-2 rounded bg-black/70 px-2 py-1 text-xs text-white">
            {zh(`作品 ${workCount}`, `${workCount} javs`)}
          </div>
        )}
        {retired ? (
          <span
            className={`pointer-events-none absolute left-2 z-[3] rounded-full px-2 py-[3px] font-bold leading-none tracking-wider text-white shadow-lg shadow-black/40 ${
              showWorkCount ? 'top-9 text-[11px]' : 'top-2 text-[12px]'
            }`}
            title={
              item?.retire_year
                ? zh(`已退役（${item.retire_year} 年）`, `Retired in ${item.retire_year}`)
                : zh('已退役', 'Retired')
            }
            style={{ backgroundColor: '#d51c44' }}
          >
            {zh('引退', 'RETIRED')}
          </span>
        ) : null}
        <button
          type="button"
          className={`card-hover-focus-visible absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full shadow-lg shadow-black/40 transition ${
            favoriteCount > 0
              ? 'bg-amber-400 text-amber-950 hover:bg-amber-300'
              : 'bg-black/65 text-white opacity-0 hover:bg-black/80 group-hover:opacity-100'
          }`}
          title={zh(`加入${terms.zhNoun}收藏夹`, `Add to ${terms.enSingular} favorite groups`)}
          aria-label={zh(`加入${terms.zhNoun}收藏夹`, `Add to ${terms.enSingular} favorite groups`)}
          onClick={handleOpenFavorites}
        >
          {favoriteCount > 0 ? (
            <StarRoundedIcon sx={{ fontSize: 18 }} />
          ) : (
            <StarBorderRoundedIcon sx={{ fontSize: 18 }} />
          )}
        </button>
        {idolExternalLinks.length > 0 ? (
          <div
            data-idol-links-open={linksOpen ? 'true' : 'false'}
            className={`card-hover-focus-visible group/idol-links absolute bottom-2 left-2 z-10 flex max-w-[calc(100%-1rem)] items-center transition-opacity ${
              linksOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
            onMouseEnter={() => setLinksOpen(true)}
            onMouseLeave={() => setLinksOpen(false)}
          >
            <button
              type="button"
              aria-label={zh('外部链接', 'External links')}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white shadow-lg shadow-black/60 transition hover:bg-black/85"
              onClick={(event) => {
                event.preventDefault()
                event.stopPropagation()
              }}
            >
              <LinkRoundedIcon sx={{ fontSize: 16 }} />
            </button>
            <div
              className={`absolute bottom-full left-0 flex w-max flex-col items-start gap-1 pb-2 ${
                linksOpen
                  ? 'pointer-events-auto visible'
                  : 'pointer-events-none invisible group-focus-within/idol-links:pointer-events-auto group-focus-within/idol-links:visible group-hover/idol-links:pointer-events-auto group-hover/idol-links:visible'
              }`}
            >
              {[
                // The extra row is stacked above the original one so the
                // existing buttons keep exactly the position they had.
                idolExternalLinks.filter((site) => site.newRow),
                idolExternalLinks.filter((site) => !site.newRow),
              ]
                .filter((row) => row.length > 0)
                .map((row, rowIndex) => (
                  <div key={`link-row-${rowIndex}`} className="flex items-center gap-1">
                    {row.map((site) => (
                      <button
                        key={site.key}
                        type="button"
                        title={zh(`在 ${site.name} 中打开`, `Open in ${site.name}`)}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-black/70 shadow-lg shadow-black/60 transition hover:bg-black/85"
                        aria-label={zh(`在 ${site.name} 中打开`, `Open in ${site.name}`)}
                        onClick={(event) => handleOpenExternalLink(event, site)}
                      >
                        <img
                          src={site.icon}
                          alt={site.name}
                          className="h-3.5 w-3.5"
                        />
                      </button>
                    ))}
                  </div>
                ))}
            </div>
          </div>
        ) : null}
        <button
          type="button"
          className="card-hover-focus-visible absolute bottom-2 right-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white opacity-0 shadow-lg shadow-black/60 transition-opacity hover:bg-black/85 group-hover:opacity-100"
          title={zh(`编辑${terms.zhNoun}封面`, `Edit ${terms.enSingular} cover`)}
          aria-label={zh(`编辑${terms.zhNoun}封面`, `Edit ${terms.enSingular} cover`)}
          onClick={handleOpenCoverEditor}
        >
          <PhotoCameraRoundedIcon sx={{ fontSize: 16 }} />
        </button>
        <button
          type="button"
          className="card-hover-focus-visible absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white opacity-0 shadow-lg shadow-black/60 transition-opacity hover:bg-black/85 group-hover:opacity-100"
          title={zh(`编辑${terms.zhNoun}信息`, `Edit ${terms.enSingular} info`)}
          aria-label={zh(`编辑${terms.zhNoun}信息`, `Edit ${terms.enSingular} info`)}
          onClick={handleOpenEditor}
        >
          <EditRoundedIcon sx={{ fontSize: 16 }} />
        </button>
      </div>
      <div
        className={`flex flex-1 select-text flex-col gap-2 p-3 ${favoriteCount > 0 ? 'idol-card-info-glass' : ''}`}
        onMouseMove={favoriteCount > 0 ? handleGlassPointerMove : undefined}
        onMouseLeave={favoriteCount > 0 ? handleGlassPointerLeave : undefined}
      >
        {favoriteCount > 0 ? (
          <>
            <span className="glass-aurora" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span className="glass-ring" aria-hidden="true" />
            <span className="glass-spec" aria-hidden="true" />
          </>
        ) : null}
        <div className="flex min-w-0 items-baseline gap-1.5 leading-tight">
          <span
            className={`group/code inline-flex min-w-0 max-w-[70%] items-center ${
              blacklisted ? 'line-through decoration-red-500/80 decoration-[1.5px]' : ''
            }`}
            title={blacklisted ? zh(`${primaryName}（已拉黑）`, `${primaryName} (blacklisted)`) : primaryName}
          >
            <span className="truncate text-sm font-semibold text-gray-950 dark:text-ui-text">
              {primaryName}
            </span>
            {primaryIsOriginal ? (
              <CopyInlineButton
                value={originalName}
                title={zh('复制日文原名', 'Copy Japanese name')}
                copiedTitle={zh('已复制', 'Copied')}
                ariaLabel={zh(`复制日文原名 ${originalName}`, `Copy Japanese name ${originalName}`)}
                copiedAriaLabel={zh('已复制名称', 'Name copied')}
                extraClassName="translate-y-[0.5px]"
              />
            ) : null}
          </span>
          {secondaryName ? (
            <span className="group/code inline-flex min-w-0 flex-1 items-center">
              <span
                className="min-w-0 truncate text-[11px] font-normal text-gray-500 dark:text-ui-faint"
                title={secondaryName}
              >
                {secondaryName}
              </span>
              {!primaryIsOriginal && secondaryName === originalName ? (
                <CopyInlineButton
                  value={originalName}
                  title={zh('复制日文原名', 'Copy Japanese name')}
                  copiedTitle={zh('已复制', 'Copied')}
                  ariaLabel={zh(`复制日文原名 ${originalName}`, `Copy Japanese name ${originalName}`)}
                  copiedAriaLabel={zh('已复制名称', 'Name copied')}
                  extraClassName="translate-y-[0.5px]"
                />
              ) : null}
            </span>
          ) : null}
        </div>
        {metaRows.length > 0 ? (
          <div className="flex flex-col gap-1.5 text-[10px] text-gray-900 dark:text-ui-text">
            {metaRows.map((row) => (
              <div
                key={row.key}
                className={`flex gap-1.5 overflow-hidden ${row.wrap ? 'flex-wrap' : 'flex-nowrap'} ${row.className || ''}`}
              >
                {row.items.map((meta) => (
                  <span
                    key={meta.key}
                    className={`inline-flex items-center ${meta.wrap ? 'whitespace-normal break-words' : 'whitespace-nowrap'}`}
                  >
                    {meta.content ?? meta.label}
                  </span>
                ))}
              </div>
            ))}
          </div>
        ) : (
          <div className="text-xs text-gray-400 dark:text-ui-faint">
            {zh('信息待补充', 'More info coming')}
          </div>
        )}
      </div>
    </a>
  )
}

export function JavIdolEditModal({
  open,
  gender,
  item,
  preferChineseName = false,
  onClose,
  onSaved,
  onMerged,
}) {
  const [form, setForm] = useState(() => buildIdolEditForm(item))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [mergeOpen, setMergeOpen] = useState(false)
  const [recognizing, setRecognizing] = useState('')
  const [recognizeNote, setRecognizeNote] = useState('')
  const actorGender = actorGenderOf(gender, item)
  const terms = actorTerms(actorGender)
  const idolId = Number(item?.id)
  const displayName = displayIdolOptionName(item, preferChineseName)

  useEffect(() => {
    if (open) {
      setForm(buildIdolEditForm(item))
      setError('')
      setSaving(false)
      setMergeOpen(false)
      setRecognizeNote('')
    }
  }, [item, open])

  if (!open || !item) return null

  const setField = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const addAliases = (value) => {
    const incoming = textToList(value)
    if (!incoming.length) return
    setForm((current) => {
      const aliases = mergeAliasLists(current.aliases, incoming)
      return { ...current, aliases, alias_input: '' }
    })
  }

  const removeAlias = (alias) => {
    setForm((current) => ({
      ...current,
      aliases: current.aliases.filter((item) => item !== alias),
    }))
  }

  const handleRecognize = async (sourceKey) => {
    const name = String(form.name || '').trim()
    if (!name) {
      setRecognizeNote(zh('请先填写名字再识别', 'Enter a name first'))
      return
    }
    setRecognizing(sourceKey)
    setRecognizeNote('')
    setError('')
    try {
      const data = await fetchJavActressProfile(name, { source: sourceKey })
      const profile = data?.profile || {}
      const source = data?.source || ''
      const next = { ...form }
      const changes = []
      // 识别结果用来校准已有值：和当前值不一致就更新，方便用户核对后保存
      const apply = (key, value, label, numeric = false) => {
        let incoming
        if (numeric) {
          const n = Number(value)
          if (!Number.isFinite(n) || n <= 0) return
          incoming = String(n)
        } else {
          incoming = String(value || '').trim()
          if (!incoming) return
        }
        const before = next[key] == null ? '' : String(next[key]).trim()
        if (before === incoming) return
        next[key] = incoming
        changes.push(`${label} ${incoming}`)
      }
      apply('roman_name', profile.roman_name, zh('罗马名', 'Roman'))
      apply('chinese_name', profile.chinese_name, zh('中文名', 'Chinese'))
      apply('birth_date', profile.birth_date, zh('生日', 'Birthday'))
      apply('height_cm', profile.height_cm, zh('身高', 'Height'), true)
      apply('bust', profile.bust, zh('胸围', 'Bust'), true)
      apply('waist', profile.waist, zh('腰围', 'Waist'), true)
      apply('hips', profile.hips, zh('臀围', 'Hips'), true)
      apply('cup', profile.cup, zh('罩杯', 'Cup'), true)
      apply('debut_year', profile.debut_year, zh('出道年', 'Debut'), true)
      apply('retire_year', profile.retire_year, zh('引退年', 'Retired'), true)
      const aliases = Array.isArray(profile.aliases) ? profile.aliases.filter(Boolean) : []
      if (aliases.length) {
        const merged = mergeAliasLists(next.aliases, aliases)
        if (merged.length > next.aliases.length) {
          const added = merged.slice(next.aliases.length)
          next.aliases = merged
          changes.push(`${zh('别名', 'Aliases')} +${added.join('、')}`)
        }
      }
      setForm(next)
      const sourceLabel =
        source === 'minnano'
          ? 'minnano'
          : source === 'avwiki'
            ? 'AV Wiki'
            : source === 'javmodel'
              ? 'JavModel'
              : source
      setRecognizeNote(
        changes.length
          ? zh(
              `已从 ${sourceLabel} 校准：${changes.join('、')}（请确认后保存）`,
              `Updated from ${sourceLabel}: ${changes.join(', ')} (confirm then save)`
            )
          : zh(
              `已从 ${sourceLabel} 核对，所有字段都一致，无需修改`,
              `Checked against ${sourceLabel}; all fields already match`
            )
      )
    } catch (err) {
      const failedLabel =
        sourceKey === 'minnano' ? 'minnano' : sourceKey === 'avbase' ? 'avbase' : 'AV Wiki'
      const helperMissing =
        sourceKey === 'minnano' && String(err?.message || '').includes('helper-unavailable')
      setRecognizeNote(
        helperMissing
          ? zh(
              'minnano 的搜索页只认你浏览器自己的通行证：请启用「JavBoss助手」脚本后重试，识别会自动让它代抓',
              'minnano only accepts your browser pass: enable the JavBoss helper script and retry'
            )
          : zh(
              `从 ${failedLabel} 识别失败：${getErrorMessage(err)}`,
              `Recognition failed from ${failedLabel}: ${getErrorMessage(err)}`
            )
      )
    } finally {
      setRecognizing('')
    }
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (!Number.isFinite(idolId) || idolId <= 0 || saving) return
    setSaving(true)
    setError('')
    try {
      const payload = buildIdolEditPayload(form)
      const updated = await updateJavIdol(idolId, payload, actorGender)
      const normalizedUpdated = {
        ...updated,
        aliases: Array.isArray(updated?.aliases) ? updated.aliases : [],
      }
      setForm(buildIdolEditForm(normalizedUpdated))
      onSaved?.(normalizedUpdated)
      onClose?.()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <AppModal
        ariaLabel={zh(`编辑${terms.zhNoun}信息`, `Edit ${terms.enSingular} info`)}
        className="p-4"
        closeDisabled={saving}
        contentClassName="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg bg-white dark:bg-ui-surface shadow-2xl"
        contentComponent="form"
        contentProps={{ onSubmit: handleSubmit }}
        onClose={onClose}
        zIndex={1600}
      >
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div className="min-w-0">
            <div className="text-base font-semibold text-gray-950 dark:text-ui-text">
              {zh(`编辑${terms.zhNoun}信息`, `Edit ${terms.enSingular} info`)}
            </div>
            <div className="truncate text-xs text-gray-500 dark:text-ui-faint">{displayName}</div>
          </div>
          <button
            type="button"
            className="flex h-8 w-8 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-ui-faint dark:hover:bg-ui-hover dark:hover:text-ui-text"
            aria-label={zh('关闭', 'Close')}
            onClick={onClose}
          >
            <CloseRoundedIcon sx={{ fontSize: 20 }} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {!terms.male && (
            <div className="mb-3 rounded border border-gray-200 bg-gray-50 p-3 dark:border-ui-border dark:bg-ui-muted">
              <div className="flex flex-wrap items-center gap-2">
                {[
                  // Same bundled icons the card's "open in ..." buttons use.
                  { key: 'minnano', label: 'minnano', icon: '/ico/minnano.png', initial: 'M' },
                  { key: 'avwiki', label: 'AV Wiki', icon: '/ico/avwiki.png', initial: 'W' },
                  { key: 'avbase', label: 'AvBase', icon: '/ico/avbase.png', initial: 'A' },
                ].map((source) => (
                  <button
                    key={source.key}
                    type="button"
                    disabled={!!recognizing || saving}
                    className="flex items-center gap-1.5 rounded border border-zinc-300 bg-zinc-100 px-3 py-1.5 text-sm font-medium text-zinc-800 transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
                    onClick={() => handleRecognize(source.key)}
                    title={zh(`从 ${source.label} 识别并校准`, `Recognize from ${source.label}`)}
                  >
                    <img
                      src={source.icon}
                      alt=""
                      aria-hidden="true"
                      className="h-4 w-4 shrink-0 rounded-sm bg-white object-contain"
                      loading="lazy"
                      onError={(event) => {
                        // Hot-linking a favicon can fail; fall back to a letter badge.
                        const img = event.currentTarget
                        const fallback = img.nextSibling
                        img.style.display = 'none'
                        if (fallback) fallback.style.display = 'inline-flex'
                      }}
                    />
                    <span
                      className="hidden h-4 w-4 shrink-0 items-center justify-center rounded-sm bg-zinc-500 text-[9px] font-bold text-white"
                      aria-hidden="true"
                    >
                      {source.initial}
                    </span>
                    {recognizing === source.key ? zh('识别中…', 'Recognizing…') : source.label}
                  </button>
                ))}
              </div>
              {recognizeNote ? (
                <div className="mt-2 text-xs text-gray-600 dark:text-ui-secondary">
                  {recognizeNote}
                </div>
              ) : null}
            </div>
          )}
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end gap-2 md:flex-nowrap">
              <TextField
                className="min-w-0 flex-1"
                label={zh('日文原名', 'Original Japanese name')}
                value={form.name}
                onChange={(value) => setField('name', value)}
              />
              <TextField
                className="min-w-0 flex-1"
                label={zh('中文名', 'Chinese name')}
                value={form.chinese_name}
                onChange={(value) => setField('chinese_name', value)}
              />
              <TextField
                className="min-w-0 flex-1"
                label={zh('罗马名', 'Roman name')}
                value={form.roman_name}
                onChange={(value) => setField('roman_name', value)}
              />
            </div>
            <div className="flex flex-wrap items-end gap-2 md:flex-nowrap">
              <TextField
                className="min-w-0 flex-1"
                label={zh('生日', 'Birth date')}
                value={form.birth_date}
                type="date"
                onChange={(value) => setField('birth_date', value)}
              />
              {!terms.male && (
                <>
                  <TextField
                    className="min-w-0 flex-1"
                    label={zh('出道年', 'Debut year')}
                    value={form.debut_year}
                    type="number"
                    min="1900"
                    max="2100"
                    placeholder={zh('如 2014', 'e.g. 2014')}
                    onChange={(value) => setField('debut_year', value)}
                  />
                  <TextField
                    className="min-w-0 flex-1"
                    label={zh('引退年', 'Retire year')}
                    value={form.retire_year}
                    type="number"
                    min="1900"
                    max="2100"
                    placeholder={zh('在役就留空', 'blank while active')}
                    onChange={(value) => setField('retire_year', value)}
                  />
                </>
              )}
              {terms.male ? (
                <>
                  <TextField
                    className="min-w-0 flex-1"
                    label={zh('身高', 'Height')}
                    value={form.height_cm}
                    type="number"
                    min="1"
                    onChange={(value) => setField('height_cm', value)}
                  />
                  <TextField
                    className="min-w-0 flex-1"
                    label={zh('体重', 'Weight')}
                    value={form.weight_kg}
                    type="number"
                    min="1"
                    onChange={(value) => setField('weight_kg', value)}
                  />
                </>
              ) : null}
            </div>
            {!terms.male && (
              <div className="flex flex-wrap items-end gap-2 md:flex-nowrap">
                <TextField
                  className="min-w-0 flex-1"
                  label={zh('身高', 'Height')}
                  value={form.height_cm}
                  type="number"
                  min="1"
                  onChange={(value) => setField('height_cm', value)}
                />
                <TextField
                  className="min-w-0 flex-1"
                  label={zh('胸围', 'Bust')}
                  value={form.bust}
                  type="number"
                  min="1"
                  onChange={(value) => setField('bust', value)}
                />
                <TextField
                  className="min-w-0 flex-1"
                  label={zh('腰围', 'Waist')}
                  value={form.waist}
                  type="number"
                  min="1"
                  onChange={(value) => setField('waist', value)}
                />
                <TextField
                  className="min-w-0 flex-1"
                  label={zh('臀围', 'Hips')}
                  value={form.hips}
                  type="number"
                  min="1"
                  onChange={(value) => setField('hips', value)}
                />
                <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-medium text-gray-700 dark:text-ui-secondary">
                  <span>{zh('罩杯', 'Cup')}</span>
                  <select
                    value={form.cup}
                    onChange={(event) => setField('cup', event.target.value)}
                    className="form-field w-full rounded border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-gray-900"
                  >
                    <option value="">{zh('未设置', 'Unset')}</option>
                    {Array.from({ length: 26 }, (_, index) => index + 1).map((value) => (
                      <option key={value} value={String(value)}>
                        {String.fromCharCode(64 + value)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </div>

          <AliasEditor
            aliases={form.aliases}
            inputValue={form.alias_input}
            onInputChange={(value) => setField('alias_input', value)}
            onAdd={addAliases}
            onRemove={removeAlias}
          />

          <div className="mt-4 flex flex-wrap gap-2 border-t pt-4">
            <button
              type="button"
              className="rounded border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover"
              onClick={() => setMergeOpen(true)}
            >
              {zh(`合并到其它${terms.zhNoun}`, `Merge into another ${terms.enSingular}`)}
            </button>
          </div>

          {error ? (
            <div className="mt-3 text-sm text-red-600 dark:text-red-300">{error}</div>
          ) : null}
        </div>

        <div className="flex justify-end gap-2 border-t px-4 py-3">
          <button
            type="button"
            className="rounded border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover"
            onClick={onClose}
            disabled={saving}
          >
            {zh('取消', 'Cancel')}
          </button>
          <button
            type="submit"
            className="rounded bg-ui-primary px-3 py-1.5 text-sm text-white enabled:hover:bg-ui-primary-hover disabled:cursor-not-allowed disabled:bg-gray-300 dark:disabled:bg-ui-hover"
            disabled={saving || !String(form.name || '').trim()}
          >
            {saving ? zh('保存中…', 'Saving...') : zh('保存', 'Save')}
          </button>
        </div>
      </AppModal>
      <JavIdolMergeModal
        open={mergeOpen}
        item={item}
        gender={actorGender}
        preferChineseName={preferChineseName}
        onClose={() => setMergeOpen(false)}
        onMerged={onMerged}
      />
    </>
  )
}

function TextField({ label, value, onChange, type = 'text', required = false, min, className = '' }) {
  return (
    <label
      className={`flex flex-col gap-1 text-sm font-medium text-gray-700 dark:text-ui-secondary ${className}`}
    >
      <span>{label}</span>
      <input
        value={value}
        type={type}
        required={required}
        min={min}
        onChange={(event) => onChange?.(event.target.value)}
        className="form-field rounded border border-gray-300 px-3 py-2 text-sm outline-none focus:border-gray-900"
      />
    </label>
  )
}

function AliasEditor({ aliases = [], inputValue = '', onInputChange, onAdd, onRemove }) {
  const commitInput = () => {
    const value = String(inputValue || '')
    if (!value.trim()) return
    onAdd?.(value)
  }

  return (
    <div className="mt-3 flex flex-col gap-1 text-sm font-medium text-gray-700 dark:text-ui-secondary">
      <div className="flex flex-wrap items-center gap-2">
        <span>{zh('别名：', 'Aliases:')}</span>
        <span className="text-xs font-normal text-gray-400 dark:text-ui-faint">
          {zh('输入后按 Enter 添加', 'Press Enter to add')}
        </span>
      </div>
      <div className="form-field-group flex min-h-[2.75rem] flex-wrap items-center gap-2 rounded border border-gray-300 bg-white px-2 py-2 focus-within:border-gray-900">
        {aliases.map((alias) => (
          <span
            key={alias}
            className="inline-flex max-w-full items-center gap-1 rounded-full border border-gray-200 bg-gray-100 px-2 py-1 text-xs font-medium text-gray-800 dark:border-ui-border dark:bg-ui-muted dark:text-ui-text"
          >
            <span className="max-w-[12rem] truncate">{alias}</span>
            <button
              type="button"
              className="flex h-4 w-4 items-center justify-center rounded-full text-gray-500 hover:bg-gray-300 hover:text-gray-900 dark:text-ui-faint dark:hover:bg-ui-hover dark:hover:text-ui-text"
              aria-label={zh(`移除别名 ${alias}`, `Remove alias ${alias}`)}
              onClick={() => onRemove?.(alias)}
            >
              ×
            </button>
          </span>
        ))}
        <input
          value={inputValue}
          onChange={(event) => {
            const value = event.target.value
            if (/[,\n]/.test(value)) {
              onAdd?.(value)
              return
            }
            onInputChange?.(value)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              commitInput()
            } else if (event.key === 'Backspace' && !inputValue && aliases.length > 0) {
              event.preventDefault()
              onRemove?.(aliases[aliases.length - 1])
            }
          }}
          onBlur={commitInput}
          className="form-field-input min-w-[9rem] flex-1 border-0 bg-transparent px-1 py-1 text-sm outline-none"
        />
      </div>
    </div>
  )
}

function JavIdolMergeModal({ open, gender, item, preferChineseName = false, onClose, onMerged }) {
  const [search, setSearch] = useState('')
  const [options, setOptions] = useState([])
  const [selectedId, setSelectedId] = useState(0)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const sourceId = Number(item?.id)
  const sourceName = rawIdolName(item)
  const actorGender = actorGenderOf(gender, item)
  const terms = actorTerms(actorGender)

  useEffect(() => {
    if (!open) {
      setSearch('')
      setOptions([])
      setSelectedId(0)
      setError('')
      setSaving(false)
    }
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    let cancelled = false
    const timer = window.setTimeout(() => {
      setLoading(true)
      setError('')
      fetchJavIdolOptions({ limit: 30, search, gender: actorGender })
        .then((resp) => {
          if (cancelled) return
          const items = Array.isArray(resp?.items) ? resp.items : []
          setOptions(items.filter((option) => Number(option?.id) !== sourceId))
        })
        .catch((err) => {
          if (!cancelled) setError(getErrorMessage(err))
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 180)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [actorGender, open, search, sourceId])

  if (!open || !item) return null

  const selected = options.find((option) => Number(option?.id) === selectedId)
  const selectedName = selected ? rawIdolName(selected) : ''
  const canSubmit =
    Number.isFinite(sourceId) && sourceId > 0 && Number.isFinite(selectedId) && selectedId > 0

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (!canSubmit || saving) return
    setSaving(true)
    setError('')
    try {
      const updated = await mergeJavIdols({
        canonicalId: selectedId,
        mergeIds: [sourceId],
        gender: actorGender,
      })
      onMerged?.(updated)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <AppModal
      ariaLabel={zh(`合并${terms.zhNoun}`, `Merge ${terms.enSingular}`)}
      className="p-4"
      closeDisabled={saving}
      contentClassName="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-lg bg-white dark:bg-ui-surface shadow-2xl"
      contentComponent="form"
      contentProps={{ onSubmit: handleSubmit }}
      onClose={onClose}
      zIndex={1700}
    >
      <div className="flex items-center justify-between border-b px-4 py-3">
        <div className="min-w-0">
          <div className="text-base font-semibold text-gray-950 dark:text-ui-text">
            {zh(`合并${terms.zhNoun}`, `Merge ${terms.enSingular}`)}
          </div>
          <div className="truncate text-xs text-gray-500 dark:text-ui-faint">
            {zh(
              `将 ${sourceName} 合并到目标${terms.zhNoun}`,
              `Merge ${sourceName} into target ${terms.enSingular}`
            )}
          </div>
        </div>
        <button
          type="button"
          className="flex h-8 w-8 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-ui-faint dark:hover:bg-ui-hover dark:hover:text-ui-text"
          aria-label={zh('关闭', 'Close')}
          onClick={onClose}
        >
          <CloseRoundedIcon sx={{ fontSize: 20 }} />
        </button>
      </div>

      <div className="flex flex-1 flex-col gap-3 overflow-hidden p-4">
        <label className="relative block">
          <SearchRoundedIcon
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-ui-faint"
            sx={{ fontSize: 18 }}
          />
          <input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              setSelectedId(0)
            }}
            className="form-field w-full rounded border border-gray-300 py-2 pl-9 pr-3 text-sm outline-none focus:border-gray-900"
            placeholder={zh(
              `搜索要合并到的目标${terms.zhNoun}`,
              `Search target ${terms.enSingular} to merge into`
            )}
          />
        </label>

        <div className="min-h-[12rem] overflow-y-auto rounded border border-gray-200 dark:border-ui-border">
          {loading ? (
            <div className="flex h-32 items-center justify-center text-sm text-gray-500 dark:text-ui-faint">
              {zh('加载中…', 'Loading...')}
            </div>
          ) : options.length > 0 ? (
            <div className="divide-y divide-gray-100 dark:divide-ui-border">
              {options.map((option) => {
                const id = Number(option?.id)
                const { primaryName: optionName, secondaryName: optionSecondaryName } =
                  getIdolDisplayNames(option, preferChineseName)
                const optionMeta = buildMergeOptionMeta(option)
                const checked = id === selectedId
                return (
                  <button
                    key={option.id}
                    type="button"
                    className={`flex w-full flex-col gap-1 px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-ui-hover ${
                      checked
                        ? 'bg-gray-100 text-gray-950 dark:bg-ui-muted dark:text-ui-text'
                        : 'text-gray-800 dark:text-ui-text'
                    }`}
                    onClick={() => setSelectedId(id)}
                  >
                    <span className="flex w-full min-w-0 items-center gap-2">
                      <span className="min-w-0 truncate font-medium">{optionName}</span>
                      {optionSecondaryName ? (
                        <span className="shrink-0 truncate text-xs text-gray-500 dark:text-ui-faint">
                          {optionSecondaryName}
                        </span>
                      ) : null}
                    </span>
                    {optionMeta ? (
                      <span className="w-full truncate text-xs text-gray-500 dark:text-ui-faint">
                        {optionMeta}
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="flex h-32 items-center justify-center text-sm text-gray-500 dark:text-ui-faint">
              {zh(`没有可合并的目标${terms.zhNoun}`, `No target ${terms.enSingular} found`)}
            </div>
          )}
        </div>

        {selected ? (
          <div className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
            {zh(
              `"${sourceName}" 将作为 "${selectedName}" 的别名存在，当前${terms.zhNoun}记录会被删除，相关数据迁移会自动完成。此操作无法撤回，请仔细核实后操作。`,
              `"${sourceName}" will exist as an alias of "${selectedName}". The current ${terms.enSingular} record will be deleted, and related data migration will be completed automatically. This action cannot be undone; verify carefully before continuing.`
            )}
          </div>
        ) : null}

        {error ? <div className="text-sm text-red-600 dark:text-red-300">{error}</div> : null}
      </div>

      <div className="flex justify-end gap-2 border-t px-4 py-3">
        <button
          type="button"
          className="rounded border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover"
          onClick={onClose}
          disabled={saving}
        >
          {zh('取消', 'Cancel')}
        </button>
        <button
          type="submit"
          className="rounded bg-ui-primary px-3 py-1.5 text-sm text-white enabled:hover:bg-ui-primary-hover disabled:cursor-not-allowed disabled:bg-gray-300 dark:disabled:bg-ui-hover"
          disabled={!canSubmit || saving}
        >
          {saving ? zh('合并中…', 'Merging...') : zh('确认合并', 'Merge')}
        </button>
      </div>
    </AppModal>
  )
}

function displayIdolOptionName(item, preferChineseName = false) {
  return getIdolDisplayNames(item, preferChineseName).primaryName
}

function rawIdolName(item) {
  return String(item?.name || '').trim() || zh('未知女优', 'Unknown idol')
}

function buildMergeOptionMeta(item) {
  return joinUniqueDisplayParts(
    [
      typeof item?.height_cm === 'number' ? `${item.height_cm}cm` : '',
      formatBirthDateWithAge(item?.birth_date, item?.first_work_unix, item?.last_work_unix),
      formatBwh(item),
      formatCup(item?.cup),
    ],
    []
  )
}

function buildIdolEditForm(item) {
  return {
    name: String(item?.name || ''),
    roman_name: String(item?.roman_name || ''),
    chinese_name: String(item?.chinese_name || ''),
    height_cm: valueToInput(item?.height_cm),
    weight_kg: valueToInput(item?.weight_kg),
    birth_date: formatBirthDate(item?.birth_date),
    bust: valueToInput(item?.bust),
    waist: valueToInput(item?.waist),
    hips: valueToInput(item?.hips),
    cup: valueToInput(item?.cup),
    debut_year: valueToInput(item?.debut_year),
    retire_year: valueToInput(item?.retire_year),
    aliases: mergeAliasLists([], Array.isArray(item?.aliases) ? item.aliases : []),
    alias_input: '',
  }
}

function buildIdolEditPayload(form) {
  const aliases = mergeAliasLists(form.aliases, textToList(form.alias_input))
  return {
    name: String(form.name || '').trim(),
    roman_name: String(form.roman_name || '').trim(),
    chinese_name: String(form.chinese_name || '').trim(),
    height_cm: parseNullableInt(form.height_cm),
    weight_kg: parseNullableInt(form.weight_kg),
    birth_date: String(form.birth_date || '').trim() || null,
    bust: parseNullableInt(form.bust),
    waist: parseNullableInt(form.waist),
    hips: parseNullableInt(form.hips),
    cup: parseNullableInt(form.cup),
    debut_year: parseNullableInt(form.debut_year),
    retire_year: parseNullableInt(form.retire_year),
    aliases,
  }
}

function valueToInput(value) {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : ''
}

function parseNullableInt(value) {
  const raw = String(value || '').trim()
  if (!raw) return null
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

function textToList(value) {
  return String(value || '')
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

function mergeAliasLists(current = [], incoming = []) {
  const seen = new Set()
  const aliases = []
  for (const value of [...current, ...incoming]) {
    const alias = String(value || '').trim()
    if (!alias) continue
    const key = alias.toLocaleLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    aliases.push(alias)
  }
  return aliases
}

function formatBirthDate(value) {
  if (!value) return ''
  if (typeof value === 'string') {
    return value.slice(0, 10)
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10)
  }
  return ''
}

// buildBirthDisplay returns the birthday line as text plus a node in which the
// age at the works is highlighted (serif, magenta) while the rest stays plain.
function buildBirthDisplay(value, firstWorkUnix, lastWorkUnix, gender, retireAge) {
  const birthDate = formatBirthDate(value)
  if (!birthDate) return null
  const firstWorkAge = calculateAgeAt(birthDate, firstWorkUnix)
  const lastWorkAge = calculateAgeAt(birthDate, lastWorkUnix)
  const age = calculateAge(birthDate)
  const hasSpan = Number.isFinite(firstWorkAge) && firstWorkAge > 0 && Number.isFinite(lastWorkAge) && lastWorkAge > 0
  const span = hasSpan
    ? firstWorkAge === lastWorkAge
      ? zh(`${firstWorkAge}岁`, `${firstWorkAge}`)
      : zh(`${firstWorkAge}–${lastWorkAge}岁`, `${firstWorkAge}-${lastWorkAge}`)
    : ''
  const nowAge = Number.isFinite(age) && age >= 0 ? age : null
  const retiredAge = Number.isFinite(retireAge) && retireAge > 0 ? retireAge : null
  const isMale = String(gender || '').toLowerCase() === 'male'
  const open = zh('（', ' (')
  const close = zh('）', ')')
  const content = (
    <>
      {birthDate}
      {span || nowAge !== null ? open : null}
      {span ? (
        isMale ? (
          <span
            className="font-serif font-bold text-blue-600 dark:text-blue-300"
            style={{ fontSize: '13px', lineHeight: 1 }}
          >
            {span}
          </span>
        ) : (
          <span
            className="font-serif font-bold"
            style={{ color: 'rgb(192, 38, 211)', fontSize: '13px', lineHeight: 1 }}
          >
            {span}
          </span>
        )
      ) : null}
      {retiredAge !== null ? (
        <>
          {span ? zh(' | ', ' | ') : null}
          <span
            className="font-bold"
            style={{ color: '#d51c44' }}
            title={zh('引退时的年龄', 'Age at retirement')}
          >
            {zh(`${retiredAge}岁`, `${retiredAge}`)}
          </span>
        </>
      ) : null}
      {(span || retiredAge !== null) && nowAge !== null ? zh(' | ', ' | ') : null}
      {nowAge !== null ? zh(`${nowAge}岁`, `${nowAge}`) : null}
      {(span || nowAge !== null || retiredAge !== null)
        ? span || retiredAge !== null
          ? close
          : zh('）', ' now)')
        : null}
    </>
  )
  return {
    text: formatBirthDateWithAge(value, firstWorkUnix, lastWorkUnix, retiredAge),
    content,
  }
}

function formatBirthDateWithAge(value, firstWorkUnix, lastWorkUnix, retireAge) {
  const birthDate = formatBirthDate(value)
  if (!birthDate) return ''

  const age = calculateAge(birthDate)
  const firstWorkAge = calculateAgeAt(birthDate, firstWorkUnix)
  const lastWorkAge = calculateAgeAt(birthDate, lastWorkUnix)
  const retiredAge = Number.isFinite(retireAge) && retireAge > 0 ? retireAge : null
  if (
    Number.isFinite(firstWorkAge) && firstWorkAge > 0 &&
    Number.isFinite(lastWorkAge) && lastWorkAge > 0 &&
    Number.isFinite(age) && age >= 0
  ) {
    // Age span across the works in the library, then the age today. When every
    // work was made at the same age the range collapses to a single number.
    const span = firstWorkAge === lastWorkAge ? `${firstWorkAge}岁` : `${firstWorkAge}–${lastWorkAge}岁`
    const spanEn = firstWorkAge === lastWorkAge ? `${firstWorkAge}` : `${firstWorkAge}-${lastWorkAge}`
    const retiredZh = retiredAge !== null ? `${retiredAge}岁 | ` : ''
    const retiredEn = retiredAge !== null ? `${retiredAge} | ` : ''
    return zh(
      `${birthDate}（${span} | ${retiredZh}${age}岁）`,
      `${birthDate} (${spanEn} | ${retiredEn}${age} now)`
    )
  }
  if (!Number.isFinite(age) || age < 0) {
    return birthDate
  }
  return zh(`${birthDate}（${age}岁）`, `${birthDate} (${age} years old)`)
}

function calculateAgeAt(birthDate, unixSeconds) {
  const seconds = Number(unixSeconds) || 0
  if (!seconds) return null
  const birth = new Date(`${birthDate}T00:00:00`)
  const at = new Date(seconds * 1000)
  if (Number.isNaN(birth.getTime()) || Number.isNaN(at.getTime())) return null
  let age = at.getFullYear() - birth.getFullYear()
  const monthDiff = at.getMonth() - birth.getMonth()
  const dayDiff = at.getDate() - birth.getDate()
  if (monthDiff < 0 || (monthDiff === 0 && dayDiff < 0)) {
    age -= 1
  }
  return age
}

function calculateAge(birthDate) {
  const date = new Date(`${birthDate}T00:00:00`)
  if (Number.isNaN(date.getTime())) return null

  const now = new Date()
  let age = now.getFullYear() - date.getFullYear()
  const monthDiff = now.getMonth() - date.getMonth()
  const dayDiff = now.getDate() - date.getDate()
  if (monthDiff < 0 || (monthDiff === 0 && dayDiff < 0)) {
    age -= 1
  }
  return age
}

function formatBwh(item) {
  const bust = item?.bust
  const waist = item?.waist
  const hips = item?.hips
  if (typeof bust === 'number' && typeof waist === 'number' && typeof hips === 'number') {
    return zh(`胸${bust}-腰${waist}-臀${hips}`, `B${bust}-W${waist}-H${hips}`)
  }
  return ''
}

function formatBwhDisplay(value) {
  if (!value) return ''

  return value.split(/(\d+)/).map((part, index) =>
    /^\d+$/.test(part) ? (
      <span key={`${part}-${index}`} className="relative top-[0.5px] inline-block tabular-nums">
        {part}
      </span>
    ) : (
      part
    )
  )
}

function formatCup(value) {
  if (typeof value !== 'number' || value <= 0) return ''
  const letter = String.fromCharCode(64 + value)
  return zh(`${letter}罩杯`, `${letter} cup`)
}

function buildMetaRows({ birthDate, birthDisplay, height, bwh, bwhDisplay, cup, aliases = [] }) {
  const rows = []
  const aliasText = joinUniqueDisplayParts(aliases, [], ', ')
  if (aliasText) {
    rows.push({
      key: 'aliases',
      wrap: true,
      items: [
        {
          key: `aliases-${aliasText}`,
          label: zh(`别名：${aliasText}`, `Alias: ${aliasText}`),
          wrap: true,
        },
      ],
    })
  }
  if (birthDate) {
    rows.push({
      key: 'row-2',
      items: [{ key: `birth-${birthDate}`, label: birthDate, content: birthDisplay?.content }],
    })
  }

  const rowTwo = []
  if (height) {
    rowTwo.push({ key: `height-${height}`, label: height })
  }
  if (bwh) {
    rowTwo.push({ key: `bwh-${bwh}`, label: bwh, content: bwhDisplay })
  }
  if (cup) {
    rowTwo.push({ key: `cup-${cup}`, label: cup })
  }
  if (rowTwo.length > 0) {
    rows.push({ key: 'row-3', items: rowTwo })
  }
  return rows
}

function joinUniqueDisplayParts(values, exclude = [], separator = ' · ') {
  const excluded = new Set(exclude.map((value) => String(value || '').trim()).filter(Boolean))
  const seen = new Set()
  const parts = []
  for (const value of values) {
    const trimmed = String(value || '').trim()
    if (!trimmed || excluded.has(trimmed) || seen.has(trimmed)) {
      continue
    }
    seen.add(trimmed)
    parts.push(trimmed)
  }
  return parts.join(separator)
}
