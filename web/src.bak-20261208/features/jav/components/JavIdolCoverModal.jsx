import { preferChineseTitle } from '@/features/jav/titleTranslation'
import { useEffect, useMemo, useRef, useState } from 'react'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import ImageRoundedIcon from '@mui/icons-material/ImageRounded'
import RestartAltRoundedIcon from '@mui/icons-material/RestartAltRounded'
import SaveRoundedIcon from '@mui/icons-material/SaveRounded'
import UploadFileRoundedIcon from '@mui/icons-material/UploadFileRounded'
import {
  fetchJavIdolCoverOptions,
  updateJavIdolCover,
  updateJavIdolCoverURL,
  uploadJavIdolCover,
} from '@/features/jav/api'
import AppModal from '@/shared/ui/AppModal'
import { getJavDisplayTitle } from '@/utils/jav'
import { useStore } from '@/store'
import { zh } from '@/utils/i18n'
import { getErrorMessage } from '@/utils/errors'
import { getIdolDisplayName } from '@/utils/javIdol'
import { actorGenderOf, actorTerms } from '@/utils/actorTabs'
import { COVER_VISIBLE_RATIO, PORTRAIT_COVER_ASPECT } from '@/features/jav/coverCrop'

export const IDOL_COVER_VISIBLE_RATIO = COVER_VISIBLE_RATIO
export const IDOL_COVER_DEFAULT_CROP_LEFT = 1 - IDOL_COVER_VISIBLE_RATIO
// Where the visible window sits by default when the image is taller than the
// frame: 30% down the available range, which keeps a little headroom above the
// face instead of cutting dead centre.
export const IDOL_COVER_DEFAULT_CROP_TOP_RATIO = 0.3

export function normalizeIdolCoverCropLeft(value) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return IDOL_COVER_DEFAULT_CROP_LEFT
  return Math.min(Math.max(parsed, 0), 1)
}

export function normalizeIdolCoverCropTop(value) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return null
  return Math.min(Math.max(parsed, 0), 1)
}

function getCoverVisibleRatio(size) {
  const imageWidth = Number(size?.width)
  const imageHeight = Number(size?.height)
  if (
    !Number.isFinite(imageWidth) ||
    !Number.isFinite(imageHeight) ||
    imageWidth <= 0 ||
    imageHeight <= 0
  ) {
    return IDOL_COVER_VISIBLE_RATIO
  }
  const imageAspect = imageWidth / imageHeight
  if (imageAspect <= 0) return IDOL_COVER_VISIBLE_RATIO
  return Math.min(1, PORTRAIT_COVER_ASPECT / imageAspect)
}

// Portion of the image height that stays visible. Below 1 only for images that
// are taller than the card frame — exactly the case the vertical crop is for.
function getCoverVisibleHeightRatio(size) {
  const imageWidth = Number(size?.width)
  const imageHeight = Number(size?.height)
  if (
    !Number.isFinite(imageWidth) ||
    !Number.isFinite(imageHeight) ||
    imageWidth <= 0 ||
    imageHeight <= 0
  ) {
    return 1
  }
  const imageAspect = imageWidth / imageHeight
  if (imageAspect <= 0) return 1
  return Math.min(1, imageAspect / PORTRAIT_COVER_ASPECT)
}

function normalizeDynamicCropLeft(value, maxCropLeft) {
  const parsed = Number(value)
  const max = Number(maxCropLeft)
  if (!Number.isFinite(parsed)) return 0
  if (!Number.isFinite(max) || max <= 0) return 0
  return Math.min(Math.max(parsed, 0), max)
}

function getIdolCoverCode(item) {
  return String(item?.cover_code || '').trim()
}

export default function JavIdolCoverModal({
  open,
  gender,
  item,
  preferChineseName = false,
  allowUpload = false,
  showWorkCovers = true,
  onClose,
  onSaved,
}) {
  const previewRef = useRef(null)
  const fileRef = useRef(null)
  const [options, setOptions] = useState([])
  const [file, setFile] = useState(null)
  const [coverUrl, setCoverUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [selectedJavId, setSelectedJavId] = useState(0)
  const [cropLeft, setCropLeft] = useState(IDOL_COVER_DEFAULT_CROP_LEFT)
  const [cropTop, setCropTop] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [imageFailed, setImageFailed] = useState(false)
  const [imageSize, setImageSize] = useState(null)

  const idolId = Number(item?.id)
  const itemCoverCode = getIdolCoverCode(item)
  const actorGender = actorGenderOf(gender, item)
  const terms = actorTerms(actorGender)

  useEffect(() => {
    if (!open || !Number.isFinite(idolId) || idolId <= 0) return undefined
    setError('')
    setOptions([])
    setSelectedJavId(showWorkCovers ? Number(item?.cover_jav_id) || 0 : 0)
    setCropLeft(normalizeIdolCoverCropLeft(item?.cover_crop_left ?? IDOL_COVER_DEFAULT_CROP_LEFT))
    setCropTop(normalizeIdolCoverCropTop(item?.cover_crop_top))
    setFile(null)
    setCoverUrl('')
    // A work cover cannot show a male actor, so male actor covers never load a
    // work-cover list; only female idols need that list.
    if (!showWorkCovers) {
      setLoading(false)
      return undefined
    }
    let cancelled = false
    setLoading(true)
    fetchJavIdolCoverOptions(idolId, actorGender)
      .then((items) => {
        if (cancelled) return
        setOptions(items)
        setSelectedJavId((current) => {
          if (current && items.some((option) => Number(option.id) === current)) return current
          const matched = items.find(
            (option) => String(option?.code || '').trim() === itemCoverCode
          )
          return matched ? Number(matched.id) : 0
        })
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [
    actorGender,
    idolId,
    itemCoverCode,
    item?.cover_crop_left,
    item?.cover_crop_top,
    item?.cover_jav_id,
    open,
    showWorkCovers,
  ])

  useEffect(() => {
    if (!open) {
      setDragging(false)
      setImageFailed(false)
      setImageSize(null)
      setFile(null)
      setCoverUrl('')
    }
  }, [open])

  const selectedOption = useMemo(
    () => options.find((option) => Number(option?.id) === Number(selectedJavId)) || null,
    [options, selectedJavId]
  )
  const previewCode = String(selectedOption?.code || itemCoverCode).trim()
  // A picked local file or a pasted URL is previewed right away, so the crop
  // selection is made on the very image that will become the cover.
  const localPreview = useMemo(() => (file ? URL.createObjectURL(file) : ''), [file])
  useEffect(
    () => () => {
      if (localPreview) URL.revokeObjectURL(localPreview)
    },
    [localPreview]
  )
  const linkedUrl = String(coverUrl || '').trim()
  const previewSrc =
    localPreview ||
    linkedUrl ||
    (previewCode ? `/jav/${encodeURIComponent(previewCode)}/cover` : '')
  const translateTitle = useStore((state) => preferChineseTitle(state.config))
  const title = selectedOption ? getJavDisplayTitle(selectedOption, translateTitle) : ''
  const visibleRatio = getCoverVisibleRatio(imageSize)
  const visibleHeightRatio = getCoverVisibleHeightRatio(imageSize)
  const maxCropLeft = Math.max(0, 1 - visibleRatio)
  const maxCropTop = Math.max(0, 1 - visibleHeightRatio)
  const displayCropLeft = Math.min(cropLeft, maxCropLeft)
  const needsVerticalCrop = maxCropTop > 0.005
  const displayCropTop = needsVerticalCrop
    ? Math.min(cropTop ?? maxCropTop * IDOL_COVER_DEFAULT_CROP_TOP_RATIO, maxCropTop)
    : 0

  useEffect(() => {
    setImageSize(null)
  }, [previewSrc])

  const setCropFromPointer = (clientX, clientY) => {
    const rect = previewRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0 || rect.height <= 0) return
    const ratioX = (clientX - rect.left) / rect.width
    setCropLeft(normalizeDynamicCropLeft(ratioX - visibleRatio / 2, maxCropLeft))
    if (needsVerticalCrop) {
      const ratioY = (clientY - rect.top) / rect.height
      setCropTop(normalizeDynamicCropLeft(ratioY - visibleHeightRatio / 2, maxCropTop))
    }
  }

  const handlePointerDown = (event) => {
    if (!previewSrc) return
    event.preventDefault()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    setDragging(true)
    setCropFromPointer(event.clientX, event.clientY)
  }

  const handlePointerMove = (event) => {
    if (!dragging) return
    setCropFromPointer(event.clientX, event.clientY)
  }

  const handlePointerUp = () => {
    setDragging(false)
  }

  const handleSave = async () => {
    if (!Number.isFinite(idolId) || idolId <= 0 || saving || loading) return
    setSaving(true)
    setError('')
    try {
      const url = String(coverUrl || '').trim()
      if (allowUpload && file) {
        await uploadJavIdolCover(idolId, file, actorGender)
      } else if (allowUpload && url) {
        await updateJavIdolCoverURL(idolId, url, actorGender)
      }
      // A male actor cover never comes from a work cover, so there is no
      // cover_jav_id to keep. For female idols, an uploaded/linked image also
      // becomes the cover itself and clears the previously selected work cover.
      let javId = 0
      if (showWorkCovers && !(allowUpload && (file || url))) {
        javId = Number(selectedJavId) || 0
      }
      const updated = await updateJavIdolCover(
        idolId,
        {
          javId,
          cropLeft: displayCropLeft,
          cropTop: needsVerticalCrop ? displayCropTop : null,
        },
        actorGender
      )
      onSaved?.(updated)
      onClose?.()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  if (!open) return null

  return (
    <AppModal
      ariaLabel={zh(`${terms.zhNoun}封面`, `${terms.enSingularCap} cover`)}
      className="px-4 py-6"
      closeDisabled={saving}
      contentClassName="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg bg-white dark:bg-ui-surface shadow-2xl"
      onClose={onClose}
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-ui-border">
        <div className="min-w-0">
          <div className="truncate text-base font-semibold text-slate-950 dark:text-ui-text">
            {getIdolDisplayName(item, preferChineseName)}
          </div>
          <div className="text-xs text-slate-500 dark:text-ui-faint">{zh('封面', 'Cover')}</div>
        </div>
        <button
          type="button"
          className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:text-ui-faint dark:hover:bg-ui-hover"
          onClick={onClose}
          aria-label={zh('关闭', 'Close')}
        >
          <CloseOutlinedIcon sx={{ fontSize: 18 }} />
        </button>
      </div>

      <div className="grid min-h-0 flex-1 gap-0 overflow-hidden md:grid-cols-[18rem_minmax(0,1fr)]">
        <div className="min-h-[12rem] overflow-y-auto border-b border-slate-200 dark:border-ui-border md:border-b-0 md:border-r">
          {allowUpload ? (
            <div className="border-b border-slate-200 px-3 py-3 dark:border-ui-border">
              <div className="text-[13px] font-semibold text-slate-900 dark:text-ui-text">
                {zh('上传图片', 'Upload image')}
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png"
                className="hidden"
                onChange={(event) => {
                  setFile(event.target.files?.[0] || null)
                  setError('')
                }}
                disabled={saving}
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 rounded border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover"
                  onClick={() => fileRef.current?.click()}
                  disabled={saving}
                >
                  <UploadFileRoundedIcon sx={{ fontSize: 15 }} />
                  {zh('选择本地图片', 'Choose image')}
                </button>
                <span className="min-w-0 truncate text-xs text-slate-500 dark:text-ui-faint">
                  {file ? file.name : zh('JPG / PNG，小于 12MB', 'JPG / PNG, under 12MB')}
                </span>
              </div>
              <input
                type="url"
                value={coverUrl}
                onChange={(event) => {
                  setCoverUrl(event.target.value)
                  if (error) setError('')
                }}
                placeholder={zh('或输入图片链接 https://…', 'Or paste an image URL https://…')}
                className="form-field mt-2 w-full rounded-md border border-gray-300 px-2 py-1.5 text-xs text-gray-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                disabled={saving}
              />
              {file && String(coverUrl || '').trim() ? (
                <div className="mt-1.5 text-xs text-amber-600 dark:text-amber-300">
                  {zh(
                    '同时选择了图片和链接，保存时优先使用上传的图片。',
                    'Both an image and a URL were provided; the uploaded image takes priority.'
                  )}
                </div>
              ) : null}
            </div>
          ) : null}
          {showWorkCovers ? (
            <>
              <button
                type="button"
                className={`flex w-full items-center gap-2 border-b px-3 py-2 text-left text-sm ${
                  selectedJavId === 0
                    ? 'bg-slate-900 text-white dark:bg-ui-blue-surface dark:text-blue-300'
                    : 'hover:bg-slate-50 dark:hover:bg-ui-hover'
                }`}
                onClick={() => {
                  setSelectedJavId(0)
                  setImageFailed(false)
                }}
              >
                <ImageRoundedIcon sx={{ fontSize: 17 }} />
                <span className="min-w-0 flex-1 truncate">{zh('自动选择', 'Auto')}</span>
              </button>
              {loading ? (
                <div className="px-3 py-4 text-sm text-slate-500 dark:text-ui-faint">
                  {zh('加载中…', 'Loading...')}
                </div>
              ) : options.length > 0 ? (
                options.map((option) => {
                  const active = Number(option.id) === Number(selectedJavId)
                  const optionTitle = getJavDisplayTitle(option, translateTitle)
                  return (
                    <button
                      key={option.id}
                      type="button"
                      className={`flex w-full flex-col gap-0.5 border-b px-3 py-2 text-left text-sm ${
                        active
                          ? 'bg-slate-900 text-white dark:bg-ui-blue-surface dark:text-blue-300'
                          : 'hover:bg-slate-50 dark:hover:bg-ui-hover'
                      }`}
                      onClick={() => {
                        setSelectedJavId(Number(option.id))
                        setImageFailed(false)
                      }}
                    >
                      <span className="flex w-full items-center gap-2">
                        <span className="font-semibold">{option.code}</span>
                        {option.solo ? (
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] ${
                              active
                                ? 'bg-white/20 text-white'
                                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                            }`}
                          >
                            {zh('单人', 'Solo')}
                          </span>
                        ) : null}
                      </span>
                      {optionTitle && optionTitle !== option.code ? (
                        <span className="line-clamp-2 text-xs opacity-75">{optionTitle}</span>
                      ) : null}
                    </button>
                  )
                })
              ) : (
                <div className="px-3 py-4 text-sm text-slate-500 dark:text-ui-faint">
                  {zh('暂无可用作品', 'No available works')}
                </div>
              )}
            </>
          ) : null}
        </div>

        <div className="min-h-0 overflow-y-auto p-4">
          <div className="mx-auto max-w-3xl">
            <div className="mb-2 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-slate-900 dark:text-ui-text">
                  {previewCode || zh('无封面', 'No cover')}
                </div>
                {title && title !== previewCode ? (
                  <div className="truncate text-xs text-slate-500 dark:text-ui-faint">{title}</div>
                ) : null}
              </div>
              <div className="text-xs tabular-nums text-slate-500 dark:text-ui-faint">
                {Math.round(displayCropLeft * 100)}%
              </div>
            </div>

            <div className="flex w-full justify-center overflow-hidden rounded bg-slate-100 dark:bg-ui-muted">
              <div
                ref={previewRef}
                className={`relative shrink-0 select-none ${
                  showWorkCovers ? 'w-full' : 'max-w-full'
                }`}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
              >
                {previewSrc && !imageFailed ? (
                  <img
                    src={previewSrc}
                    alt={previewCode || zh('封面预览', 'Cover preview')}
                    className={
                      showWorkCovers ? 'block w-full' : 'block max-h-[60vh] w-auto max-w-full'
                    }
                    draggable={false}
                    onLoad={(event) => {
                      const img = event.currentTarget
                      setImageSize({ width: img.naturalWidth, height: img.naturalHeight })
                    }}
                    onError={() => {
                      setImageFailed(true)
                      setImageSize(null)
                    }}
                  />
                ) : (
                  <div
                    className={`flex aspect-[800/538] items-center justify-center text-sm text-slate-500 dark:text-ui-faint ${
                      showWorkCovers ? 'w-full' : 'w-[32rem] max-w-full'
                    }`}
                  >
                    {zh('封面待下载', 'Cover pending')}
                  </div>
                )}
                {previewSrc && !imageFailed ? (
                  <div
                    className="absolute border-2 border-white bg-white/10 shadow-[0_0_0_999px_rgba(15,23,42,0.75)]"
                    style={{
                      left: `${displayCropLeft * 100}%`,
                      top: `${displayCropTop * 100}%`,
                      width: `${visibleRatio * 100}%`,
                      height: `${visibleHeightRatio * 100}%`,
                    }}
                  >
                    <div className="absolute inset-y-0 left-0 w-1 bg-white/80" />
                    <div className="absolute inset-y-0 right-0 w-1 bg-white/80" />
                  </div>
                ) : null}
              </div>
            </div>

            <label className="mt-4 flex items-center gap-3 text-sm text-slate-700 dark:text-ui-secondary">
              <span className="w-10 shrink-0">{zh('左右', 'Left')}</span>
              <input
                type="range"
                min="0"
                max={maxCropLeft}
                step="0.001"
                value={displayCropLeft}
                onChange={(event) =>
                  setCropLeft(normalizeDynamicCropLeft(event.target.value, maxCropLeft))
                }
                className="min-w-0 flex-1 accent-slate-900 dark:accent-blue-400"
              />
            </label>

            {needsVerticalCrop ? (
              <label className="mt-2 flex items-center gap-3 text-sm text-slate-700 dark:text-ui-secondary">
                <span className="w-10 shrink-0">{zh('上下', 'Top')}</span>
                <input
                  type="range"
                  min="0"
                  max={maxCropTop}
                  step="0.001"
                  value={displayCropTop}
                  onChange={(event) =>
                    setCropTop(normalizeDynamicCropLeft(event.target.value, maxCropTop))
                  }
                  className="min-w-0 flex-1 accent-slate-900 dark:accent-blue-400"
                />
              </label>
            ) : (
              <div className="mt-2 text-xs text-slate-500 dark:text-ui-faint">
                {zh(
                  '这张图高度刚好，不需要上下调整；直接在图上拖动或拖左右滑块即可。',
                  'This image already fits the height; drag on the picture or use the left slider.'
                )}
              </div>
            )}

            {error ? (
              <div className="mt-3 text-sm text-rose-600 dark:text-rose-300">{error}</div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-3 dark:border-ui-border">
        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover"
          onClick={() => {
            setSelectedJavId(0)
            setCropLeft(IDOL_COVER_DEFAULT_CROP_LEFT)
            setCropTop(null)
            setImageFailed(false)
          }}
        >
          <RestartAltRoundedIcon sx={{ fontSize: 17 }} />
          {zh('重置', 'Reset')}
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover"
            onClick={onClose}
          >
            {zh('取消', 'Cancel')}
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded bg-ui-primary px-3 py-1.5 text-sm text-white enabled:hover:bg-ui-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
            disabled={saving || loading}
            onClick={handleSave}
          >
            <SaveRoundedIcon sx={{ fontSize: 17 }} />
            {saving ? zh('保存中…', 'Saving...') : zh('保存', 'Save')}
          </button>
        </div>
      </div>
    </AppModal>
  )
}
