import {
  preferChineseTitle,
  preferChineseSeries,
  getSeriesDisplayName,
  parseTranslationConfig,
} from '@/features/jav/titleTranslation'
import SearchInput from '@/shared/ui/SearchInput'
import { useCloseOnOutsidePointer } from '@/shared/hooks/useCloseOnOutsidePointer'
import { useStore } from '@/store'
import { configFlag } from '@/utils/config'
import { useState, useRef, useMemo, useEffect } from 'react'
import {
  mergeOptionsById,
  includeSelectedOptions,
  filterOptionsByName,
  buildStudioSearchText,
  buildIdolSearchText,
  optionsByIds,
  javEditIdolNames,
  javEditScrapedTagNames,
  editableJavTitle,
  formatDateInputFromUnix,
  fetchAllJavEditOptions,
  JavEditDropdown,
  SelectedChip,
  javEditWorkCountLabel,
} from '@/features/jav/components/JavEditorFields'
import { isUserJavTag } from '@/constants/jav'
import { getJavTagDisplayName } from '@/utils/javTag'
import BrowserScrapePanel from '@/features/jav/components/BrowserScrapePanel'
import {
  findJavEditOptionByName,
  isJavEditDraft,
  javEditDraft,
  matchJavEditNames,
  splitJavEditSelection,
} from '@/utils/javEdit'
import {
  fetchJavStudioOptions,
  fetchJavSeriesOptions,
  fetchJavIdolOptions,
  lookupAvdanyuActors,
  createJavIdol,
  translateJavTitle,
  deleteJavVideos,
} from '@/features/jav/api'
import { getErrorMessage } from '@/utils/errors'
import { zh } from '@/utils/i18n'
import AppModal from '@/shared/ui/AppModal'
import { getIdolDisplayName, getIdolDisplayNames } from '@/utils/javIdol'
import AddIcon from '@mui/icons-material/Add'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined'
import { ACTOR_GENDER_FEMALE, ACTOR_GENDER_MALE, actorTerms, isMaleActor } from '@/utils/actorTabs'

function addDraftSelection(name, match, setDrafts, setSelected) {
  const option = match || javEditDraft(name)
  if (!match) setDrafts((current) => mergeOptionsById(current, [option]))
  setSelected((current) => [...new Set([...current, String(option.id)])])
}

const studioAliases = (studio) => studio.aliases || []
const seriesAliases = (series) => [series.zh_name]

// Edit option lists are shared by every JAV edit modal. Preload them once at
// app startup and cache in memory so opening the idol/actor pickers never sits
// behind "Loading..." on a chain of paginated requests.
const editOptionCaches = { actors: null, idols: null, studios: null, series: null }
const editOptionPromises = {}

function loadEditOptions(key, fetcher) {
  if (editOptionCaches[key]) return Promise.resolve(editOptionCaches[key])
  if (!editOptionPromises[key]) {
    editOptionPromises[key] = fetchAllJavEditOptions(fetcher)
      .then((items) => {
        editOptionCaches[key] = items
        return items
      })
      .finally(() => {
        delete editOptionPromises[key]
      })
  }
  return editOptionPromises[key]
}

const fetchMaleActorOptions = (options) =>
  fetchJavIdolOptions({ ...options, gender: ACTOR_GENDER_MALE })

void loadEditOptions('actors', fetchMaleActorOptions).catch(() => {})
void loadEditOptions('idols', fetchJavIdolOptions).catch(() => {})
void loadEditOptions('studios', fetchJavStudioOptions).catch(() => {})
void loadEditOptions('series', fetchJavSeriesOptions).catch(() => {})

function ActorPicker({
  pickerRef,
  title,
  terms,
  selectedOptions,
  availableOptions,
  saving,
  creating,
  optionsLoading,
  pickerOpen,
  onTogglePicker,
  onClosePicker,
  search,
  onSearchChange,
  onCreate,
  matchingOption,
  onRemove,
  onSelect,
  preferChineseName,
  onLookup,
  lookupLoading = false,
  lookupCandidates,
  onLookupAdd,
  lookupError,
}) {
  const panelRef = useRef(null)
  useEffect(() => {
    if (!pickerOpen) return undefined
    const frame = requestAnimationFrame(() => {
      // The picker expands below its row, which can fall outside the dialog's
      // scroll area and end up behind the fixed footer. Bring it into view and
      // focus the search field so Create / Done are usable right away.
      panelRef.current?.scrollIntoView({ block: 'nearest' })
      const input = panelRef.current?.querySelector('input')
      if (input && !input.disabled) input.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [pickerOpen, optionsLoading])
  return (
    <div ref={pickerRef}>
      <div className="flex items-center justify-between gap-2">
        <div className="text-[13px] font-semibold text-black dark:text-ui-text">{title}</div>
        {onLookup ? (
          <button
            type="button"
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-blue-300 px-2 py-0.5 text-[11px] font-medium text-blue-700 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-ui-border dark:text-blue-300 dark:hover:bg-ui-hover"
            onClick={onLookup}
            disabled={saving || creating || lookupLoading}
            title={zh('从 AV男優まとめ 查询本片男优', 'Look up actors from AV男優まとめ')}
          >
            {lookupLoading ? zh('查询中…', 'Looking up…') : zh('补全男优', 'Find actors')}
          </button>
        ) : null}
      </div>
      {lookupError ? (
        <div className="mt-1 text-[11px] text-red-600 dark:text-red-300">{lookupError}</div>
      ) : null}
      {lookupCandidates?.length ? (
        <div className="mt-2 rounded-md border border-blue-200 bg-blue-50/60 p-2 dark:border-ui-border dark:bg-ui-hover">
          <div className="mb-1 text-[11px] font-semibold text-gray-600 dark:text-ui-secondary">
            {zh(
              'AV男優まとめ 找到的男优（点选添加）',
              'Actors found on AV男優まとめ (click to add)'
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            {lookupCandidates.map((name) => (
              <button
                key={name}
                type="button"
                className="inline-flex items-center gap-0.5 rounded-full border border-blue-300 bg-white px-2 py-0.5 text-xs text-blue-700 hover:bg-blue-100 disabled:opacity-60 dark:border-ui-border dark:bg-ui-surface dark:text-blue-300"
                onClick={() => onLookupAdd(name)}
                disabled={saving}
              >
                <AddIcon sx={{ fontSize: 11 }} />
                {name}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {selectedOptions.map((actor) => (
          <SelectedChip
            id={actor.id}
            key={actor.id}
            label={getIdolDisplayName(actor, preferChineseName)}
            disabled={saving}
            compact
            onRemove={() => onRemove(actor.id)}
          />
        ))}
        <button
          type="button"
          className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover"
          onClick={onTogglePicker}
          disabled={saving || creating}
          title={zh(`新增${terms.zhNoun}`, `Add ${terms.enSingular}`)}
          aria-label={zh(`新增${terms.zhNoun}`, `Add ${terms.enSingular}`)}
        >
          <AddIcon sx={{ fontSize: 13 }} />
        </button>
      </div>
      {pickerOpen ? (
        <div
          ref={panelRef}
          className="mt-2 rounded-md border border-gray-200 p-2 dark:border-ui-border"
        >
          <div className="mb-2 flex items-center gap-2">
            <input
              type="text"
              value={search}
              onChange={(event) => onSearchChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                event.preventDefault()
                void onCreate()
              }}
              placeholder={zh(
                `搜索或输入${terms.zhNoun}名称`,
                `Search or enter an ${terms.enSingular} name`
              )}
              className="form-field min-w-0 flex-1 rounded border border-gray-300 px-2 py-1.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              disabled={saving || creating || optionsLoading}
            />
            <button
              type="button"
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-gray-300 px-2 py-1.5 text-xs text-gray-700 hover:bg-gray-50 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover"
              onClick={onClosePicker}
            >
              <CloseOutlinedIcon sx={{ fontSize: 14 }} />
              {zh('完成', 'Done')}
            </button>
          </div>
          <div className="max-h-44 overflow-y-auto">
            {!optionsLoading && search.trim() && !matchingOption ? (
              <button
                type="button"
                className="mb-1 flex w-full items-center gap-1 rounded bg-blue-50 px-2 py-1.5 text-left text-sm text-ui-primary-hover hover:bg-blue-100 dark:bg-ui-blue-surface dark:text-blue-300 dark:hover:bg-ui-blue-hover"
                onClick={() => void onCreate()}
                disabled={saving || creating}
              >
                <AddIcon sx={{ fontSize: 15 }} />
                {creating
                  ? zh('创建中...', 'Creating...')
                  : zh(`新建“${search.trim()}”`, `Create “${search.trim()}”`)}
              </button>
            ) : null}
            {optionsLoading ? (
              <div className="px-2 py-1 text-sm text-gray-500 dark:text-ui-faint">
                {zh('加载中...', 'Loading...')}
              </div>
            ) : availableOptions.length === 0 && !search.trim() ? (
              <div className="px-2 py-1 text-sm text-gray-500 dark:text-ui-faint">
                {zh(`暂无可添加${terms.zhNoun}`, `No ${terms.enPlural} to add`)}
              </div>
            ) : (
              availableOptions.map((actor) => {
                const { primaryName, secondaryName } = getIdolDisplayNames(actor, false)
                return (
                  <button
                    key={actor.id}
                    type="button"
                    className="flex w-full items-center gap-3 rounded px-2 py-1.5 text-left text-sm text-gray-800 hover:bg-gray-50 dark:text-ui-text dark:hover:bg-ui-hover"
                    onClick={() => onSelect(actor.id)}
                    disabled={saving}
                  >
                    <span className="flex min-w-0 flex-1 items-baseline gap-2">
                      <span className="truncate">{primaryName}</span>
                      {secondaryName ? (
                        <span className="truncate text-xs text-gray-500 dark:text-ui-faint">
                          {secondaryName}
                        </span>
                      ) : null}
                    </span>
                    <span className="shrink-0 text-xs tabular-nums text-gray-400 dark:text-ui-faint">
                      {javEditWorkCountLabel(actor?.work_count)}
                    </span>
                  </button>
                )
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}

export function JavEditModal({ open, item, ...props }) {
  return open ? <JavEditForm key={item?.id ?? 'new'} item={item} {...props} /> : null
}

function JavEditForm({
  item: initialItem,
  preferChineseName = false,
  onClose,
  onSaved,
  onDeleted,
}) {
  // Keep the opening values as the draft baseline across background item updates.
  const [item] = useState(initialItem)
  const translationCaps = useStore((state) => state.config?.jav_title_translation_capabilities)
  const reasoning = parseTranslationConfig(translationCaps).reasoning
  const translateSeries = useStore((state) => preferChineseSeries(state.config))
  const tagOptions = useStore((state) => state.javTagOptions || [])
  const loadJavTags = useStore((state) => state.loadJavTags)
  const showSimplifiedTags = useStore((state) => configFlag(state.config?.jav_tag_show_simplified))
  const [title, setTitle] = useState('')
  const [zhTitle, setZhTitle] = useState('')
  const [refreshedTitle, setRefreshedTitle] = useState(null)
  const originalMovieType = String(item?.is_uncensored ?? '')
  const [movieType, setMovieType] = useState(originalMovieType)
  const [coverUrl, setCoverUrl] = useState('')
  const [selectedTagIds, setSelectedTagIds] = useState([])
  const [selectedIdolIds, setSelectedIdolIds] = useState([])
  const [selectedScrapedTagIds, setSelectedScrapedTagIds] = useState([])
  const [createdUserTags, setCreatedUserTags] = useState([])
  const [createdScrapedTags, setCreatedScrapedTags] = useState([])
  const [createdIdols, setCreatedIdols] = useState([])
  const [selectedActorIds, setSelectedActorIds] = useState([])
  const [createdActors, setCreatedActors] = useState([])
  const [actorOptions, setActorOptions] = useState([])
  const [actorSearch, setActorSearch] = useState('')
  const [actorPickerOpen, setActorPickerOpen] = useState(false)
  const [avdanyuLoading, setAvdanyuLoading] = useState(false)
  const [avdanyuCandidates, setAvdanyuCandidates] = useState([])
  const [avdanyuError, setAvdanyuError] = useState('')
  const [creatingActor, setCreatingActor] = useState(false)
  const [selectedStudioId, setSelectedStudioId] = useState('')
  const [selectedSeriesId, setSelectedSeriesId] = useState('')
  const [idolOptions, setIdolOptions] = useState([])
  const [studioOptions, setStudioOptions] = useState([])
  const [seriesOptions, setSeriesOptions] = useState([])
  const [idolSearch, setIdolSearch] = useState('')
  const [tagSearch, setTagSearch] = useState('')
  const [scrapedTagSearch, setScrapedTagSearch] = useState('')
  const [studioSearch, setStudioSearch] = useState('')
  const [seriesSearch, setSeriesSearch] = useState('')
  const [idolPickerOpen, setIdolPickerOpen] = useState(false)
  const [tagPickerOpen, setTagPickerOpen] = useState(false)
  const [scrapedTagPickerOpen, setScrapedTagPickerOpen] = useState(false)
  const [studioDropdownOpen, setStudioDropdownOpen] = useState(false)
  const [seriesDropdownOpen, setSeriesDropdownOpen] = useState(false)
  const [optionsLoading, setOptionsLoading] = useState(false)
  const [actorOptionsLoading, setActorOptionsLoading] = useState(true)
  const [tagOptionsLoading, setTagOptionsLoading] = useState(false)
  const [optionsError, setOptionsError] = useState('')
  const [releaseDate, setReleaseDate] = useState('')
  const [durationMin, setDurationMin] = useState('')
  const [saving, setSaving] = useState(false)
  const [translationMode, setTranslationMode] = useState('')
  const translating = translationMode !== ''
  const [deleting, setDeleting] = useState(false)
  const [creatingUserTag, setCreatingUserTag] = useState(false)
  const [creatingScrapedTag, setCreatingScrapedTag] = useState(false)
  const [creatingIdol, setCreatingIdol] = useState(false)
  const [error, setError] = useState('')
  const idolPickerRef = useRef(null)
  const actorPickerRef = useRef(null)
  const scrapedTagPickerRef = useRef(null)
  const tagPickerRef = useRef(null)
  useCloseOnOutsidePointer(idolPickerOpen, idolPickerRef, setIdolPickerOpen)
  useCloseOnOutsidePointer(actorPickerOpen, actorPickerRef, setActorPickerOpen)
  useCloseOnOutsidePointer(scrapedTagPickerOpen, scrapedTagPickerRef, setScrapedTagPickerOpen)
  useCloseOnOutsidePointer(tagPickerOpen, tagPickerRef, setTagPickerOpen)
  const femaleTerms = actorTerms(ACTOR_GENDER_FEMALE)
  const maleTerms = actorTerms(ACTOR_GENDER_MALE)
  const code = String(item?.code || '').trim()
  const userTagOptions = useMemo(() => tagOptions.filter((tag) => isUserJavTag(tag)), [tagOptions])
  const scrapedTagOptions = useMemo(
    () => tagOptions.filter((tag) => !isUserJavTag(tag)),
    [tagOptions]
  )
  const currentScrapedTags = useMemo(
    () => (Array.isArray(item?.tags) ? item.tags.filter((tag) => !isUserJavTag(tag)) : []),
    [item?.tags]
  )
  const currentUserTags = useMemo(
    () => (Array.isArray(item?.tags) ? item.tags.filter((tag) => isUserJavTag(tag)) : []),
    [item?.tags]
  )
  const currentSeries = item?.series
  const mergedUserTagOptions = useMemo(
    () => mergeOptionsById(userTagOptions, [...currentUserTags, ...createdUserTags]),
    [createdUserTags, currentUserTags, userTagOptions]
  )
  const mergedScrapedTagOptions = useMemo(
    () => mergeOptionsById(scrapedTagOptions, [...currentScrapedTags, ...createdScrapedTags]),
    [createdScrapedTags, currentScrapedTags, scrapedTagOptions]
  )
  const mergedStudioOptions = useMemo(
    () => mergeOptionsById(studioOptions, item?.studio ? [item.studio] : []),
    [item?.studio, studioOptions]
  )
  const mergedSeriesOptions = useMemo(
    () => mergeOptionsById(seriesOptions, currentSeries ? [currentSeries] : []),
    [currentSeries, seriesOptions]
  )
  const mergedIdolOptions = useMemo(
    () =>
      mergeOptionsById(idolOptions, [
        ...(Array.isArray(item?.idols)
          ? item.idols.filter((idol) => !isMaleActor(idol?.gender))
          : []),
        ...createdIdols,
      ]),
    [createdIdols, idolOptions, item?.idols]
  )
  const mergedActorOptions = useMemo(
    () =>
      mergeOptionsById(actorOptions, [
        ...(Array.isArray(item?.idols)
          ? item.idols.filter((idol) => isMaleActor(idol?.gender))
          : []),
        ...createdActors,
      ]),
    [actorOptions, createdActors, item?.idols]
  )
  const visibleStudioOptions = useMemo(
    () =>
      includeSelectedOptions(
        filterOptionsByName(mergedStudioOptions, studioSearch, buildStudioSearchText),
        mergedStudioOptions,
        [selectedStudioId]
      ),
    [mergedStudioOptions, selectedStudioId, studioSearch]
  )
  const visibleSeriesOptions = useMemo(
    () =>
      includeSelectedOptions(
        filterOptionsByName(mergedSeriesOptions, seriesSearch, (series) =>
          [series.name, series.zh_name].filter(Boolean).join(' ')
        ),
        mergedSeriesOptions,
        [selectedSeriesId]
      ),
    [mergedSeriesOptions, selectedSeriesId, seriesSearch]
  )
  const visibleIdolOptions = useMemo(
    () =>
      includeSelectedOptions(
        filterOptionsByName(mergedIdolOptions, idolSearch, (idol) =>
          buildIdolSearchText(idol, preferChineseName)
        ),
        mergedIdolOptions,
        selectedIdolIds
      ),
    [idolSearch, mergedIdolOptions, preferChineseName, selectedIdolIds]
  )
  const visibleActorOptions = useMemo(
    () =>
      includeSelectedOptions(
        filterOptionsByName(mergedActorOptions, actorSearch, (actor) =>
          buildIdolSearchText(actor, preferChineseName)
        ),
        mergedActorOptions,
        selectedActorIds
      ),
    [actorSearch, mergedActorOptions, preferChineseName, selectedActorIds]
  )
  const visibleTagOptions = useMemo(
    () =>
      includeSelectedOptions(
        filterOptionsByName(mergedUserTagOptions, tagSearch),
        mergedUserTagOptions,
        selectedTagIds
      ),
    [mergedUserTagOptions, selectedTagIds, tagSearch]
  )
  const visibleScrapedTagOptions = useMemo(
    () =>
      filterOptionsByName(mergedScrapedTagOptions, scrapedTagSearch, (tag) =>
        [tag?.original_name, tag?.name, tag?.simplified_name, getJavTagDisplayName(tag, true)]
          .filter(Boolean)
          .join(' ')
      ),
    [mergedScrapedTagOptions, scrapedTagSearch]
  )
  const selectedIdolOptions = useMemo(
    () => optionsByIds(mergedIdolOptions, selectedIdolIds),
    [mergedIdolOptions, selectedIdolIds]
  )
  const selectedActorOptions = useMemo(
    () => optionsByIds(mergedActorOptions, selectedActorIds),
    [mergedActorOptions, selectedActorIds]
  )
  const selectedTagOptions = useMemo(
    () => optionsByIds(mergedUserTagOptions, selectedTagIds),
    [mergedUserTagOptions, selectedTagIds]
  )
  const selectedScrapedTagOptions = useMemo(
    () => optionsByIds(mergedScrapedTagOptions, selectedScrapedTagIds),
    [mergedScrapedTagOptions, selectedScrapedTagIds]
  )
  const matchingIdolOption = useMemo(
    () =>
      findJavEditOptionByName(mergedIdolOptions, idolSearch, (idol) =>
        javEditIdolNames(idol, preferChineseName)
      ),
    [idolSearch, mergedIdolOptions, preferChineseName]
  )
  const matchingActorOption = useMemo(
    () =>
      findJavEditOptionByName(mergedActorOptions, actorSearch, (actor) =>
        javEditIdolNames(actor, preferChineseName)
      ),
    [actorSearch, mergedActorOptions, preferChineseName]
  )
  const matchingScrapedTagOption = useMemo(
    () =>
      findJavEditOptionByName(mergedScrapedTagOptions, scrapedTagSearch, (tag) =>
        javEditScrapedTagNames(tag, showSimplifiedTags)
      ),
    [mergedScrapedTagOptions, scrapedTagSearch, showSimplifiedTags]
  )
  const matchingUserTagOption = useMemo(
    () => findJavEditOptionByName(mergedUserTagOptions, tagSearch),
    [mergedUserTagOptions, tagSearch]
  )
  const availableIdolOptions = useMemo(
    () => visibleIdolOptions.filter((idol) => !selectedIdolIds.includes(String(idol.id))),
    [selectedIdolIds, visibleIdolOptions]
  )
  const availableActorOptions = useMemo(
    () => visibleActorOptions.filter((actor) => !selectedActorIds.includes(String(actor.id))),
    [selectedActorIds, visibleActorOptions]
  )
  const availableTagOptions = useMemo(
    () => visibleTagOptions.filter((tag) => !selectedTagIds.includes(String(tag.id))),
    [selectedTagIds, visibleTagOptions]
  )
  const availableScrapedTagOptions = useMemo(
    () => visibleScrapedTagOptions.filter((tag) => !selectedScrapedTagIds.includes(String(tag.id))),
    [selectedScrapedTagIds, visibleScrapedTagOptions]
  )

  useEffect(() => {
    let cancelled = false
    setTitle(editableJavTitle(item))
    setZhTitle(item?.zh_title || '')
    setRefreshedTitle(null)
    setCoverUrl('')
    setSelectedTagIds(
      Array.isArray(item?.tags)
        ? item.tags.filter((tag) => isUserJavTag(tag)).map((tag) => String(tag.id))
        : []
    )
    setSelectedIdolIds(
      Array.isArray(item?.idols)
        ? item.idols
            .filter((idol) => !isMaleActor(idol?.gender))
            .map((idol) => Number(idol?.id))
            .filter((id) => Number.isFinite(id) && id > 0)
            .map((id) => String(id))
        : []
    )
    setSelectedActorIds(
      Array.isArray(item?.idols)
        ? item.idols
            .filter((idol) => isMaleActor(idol?.gender))
            .map((idol) => Number(idol?.id))
            .filter((id) => Number.isFinite(id) && id > 0)
            .map((id) => String(id))
        : []
    )
    setSelectedScrapedTagIds(currentScrapedTags.map((tag) => String(tag.id)))
    setCreatedUserTags([])
    setCreatedScrapedTags([])
    setCreatedIdols([])
    setCreatedActors([])
    setSelectedStudioId(item?.studio?.id ? String(item.studio.id) : '')
    setSelectedSeriesId(currentSeries?.id ? String(currentSeries.id) : '')
    setIdolSearch('')
    setActorSearch('')
    setTagSearch('')
    setScrapedTagSearch('')
    setStudioSearch('')
    setSeriesSearch('')
    setIdolPickerOpen(false)
    setActorPickerOpen(false)
    setTagPickerOpen(false)
    setScrapedTagPickerOpen(false)
    setStudioDropdownOpen(false)
    setSeriesDropdownOpen(false)
    setOptionsError('')
    setReleaseDate(formatDateInputFromUnix(item?.release_unix))
    setDurationMin(item?.duration_min ? String(item.duration_min) : '')
    setError('')
    setSaving(false)
    setCreatingUserTag(false)
    setCreatingScrapedTag(false)
    setCreatingIdol(false)
    setCreatingActor(false)
    setTagOptionsLoading(true)
    Promise.resolve(loadJavTags?.({ skipUnchanged: true })).finally(() => {
      if (!cancelled) setTagOptionsLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [currentScrapedTags, currentSeries?.id, item, loadJavTags])

  useEffect(() => {
    let cancelled = false
    setOptionsError('')
    const reportError = (err) => {
      if (!cancelled) setOptionsError(getErrorMessage(err))
    }
    const applyOptionCache = (key, fetcher, setter, loadingSetter) => {
      if (editOptionCaches[key]) {
        setter(editOptionCaches[key])
        if (loadingSetter) loadingSetter(false)
        return
      }
      if (loadingSetter) loadingSetter(true)
      loadEditOptions(key, fetcher)
        .then((items) => {
          if (!cancelled) setter(items)
        })
        .catch((err) => {
          reportError(err)
          if (!cancelled) setter([])
        })
        .finally(() => {
          if (loadingSetter && !cancelled) loadingSetter(false)
        })
    }
    // Each picker only waits for its own list, never for studios/series.
    applyOptionCache('actors', fetchMaleActorOptions, setActorOptions, setActorOptionsLoading)
    applyOptionCache('idols', fetchJavIdolOptions, setIdolOptions, setOptionsLoading)
    applyOptionCache('studios', fetchJavStudioOptions, setStudioOptions, null)
    applyOptionCache('series', fetchJavSeriesOptions, setSeriesOptions, null)
    return () => {
      cancelled = true
    }
  }, [])

  const toggleIdolPicker = () => {
    setIdolPickerOpen((current) => !current)
    setActorPickerOpen(false)
    setScrapedTagPickerOpen(false)
    setTagPickerOpen(false)
    setScrapedTagSearch('')
    setTagSearch('')
  }

  const closeIdolPicker = () => {
    setIdolSearch('')
    setIdolPickerOpen(false)
  }

  const toggleActorPicker = () => {
    setActorPickerOpen((current) => !current)
    setIdolPickerOpen(false)
    setScrapedTagPickerOpen(false)
    setTagPickerOpen(false)
    setScrapedTagSearch('')
    setTagSearch('')
  }

  const closeActorPicker = () => {
    setActorSearch('')
    setActorPickerOpen(false)
  }

  const toggleTag = (tagId, checked) => {
    const id = String(tagId)
    setSelectedTagIds((current) => {
      const next = new Set(current)
      if (checked) {
        next.add(id)
      } else {
        next.delete(id)
      }
      return Array.from(next)
    })
  }

  const toggleIdol = (idolId, checked) => {
    const id = String(idolId)
    setSelectedIdolIds((current) => {
      const next = new Set(current)
      if (checked) {
        next.add(id)
      } else {
        next.delete(id)
      }
      return Array.from(next)
    })
  }

  const addIdol = () => {
    const name = idolSearch.trim()
    if (!name || optionsLoading) return
    addDraftSelection(name, matchingIdolOption, setCreatedIdols, setSelectedIdolIds)
    setIdolSearch('')
  }

  const toggleActor = (actorId, checked) => {
    const id = String(actorId)
    setSelectedActorIds((current) => {
      const next = new Set(current)
      if (checked) {
        next.add(id)
      } else {
        next.delete(id)
      }
      return Array.from(next)
    })
  }

  const addActor = async () => {
    const name = actorSearch.trim()
    if (!name || creatingActor || actorOptionsLoading) return
    if (matchingActorOption?.id) {
      toggleActor(matchingActorOption.id, true)
      setActorSearch('')
      return
    }
    setCreatingActor(true)
    setError('')
    try {
      const created = await createJavIdol(name, ACTOR_GENDER_MALE)
      if (!created?.id) throw new Error(zh('创建男优失败', 'Failed to create actor'))
      setCreatedActors((current) => mergeOptionsById(current, [created]))
      toggleActor(created.id, true)
      setActorSearch('')
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setCreatingActor(false)
    }
  }

  const handleAvdanyuLookup = async () => {
    const code = String(initialItem?.code || '').trim()
    if (!code) {
      setAvdanyuError(zh('当前作品没有番号，无法查询', 'No JAV code on this item'))
      return
    }
    setAvdanyuLoading(true)
    setAvdanyuError('')
    setAvdanyuCandidates([])
    try {
      const data = await lookupAvdanyuActors(code)
      const names = Array.from(
        new Set(
          (data.works || []).flatMap((w) =>
            (w.actors || []).map((a) => String(a).trim()).filter(Boolean)
          )
        )
      )
      setAvdanyuCandidates(names)
      if (names.length === 0) setAvdanyuError(zh('没有找到男优', 'No actors found'))
    } catch (err) {
      setAvdanyuError(getErrorMessage(err))
    } finally {
      setAvdanyuLoading(false)
    }
  }

  const handleAvdanyuAdd = async (name) => {
    const clean = String(name || '').trim()
    if (!clean) return
    setAvdanyuError('')
    try {
      const existing = [...actorOptions, ...createdActors].find((a) => {
        const display = getIdolDisplayName(a, false)
        return display === clean || (a?.names || []).includes(clean)
      })
      if (existing?.id) {
        toggleActor(existing.id, true)
        return
      }
      const created = await createJavIdol(clean, ACTOR_GENDER_MALE)
      if (!created?.id) throw new Error(zh('创建男优失败', 'Failed to create actor'))
      setCreatedActors((current) => mergeOptionsById(current, [created]))
      toggleActor(created.id, true)
    } catch (err) {
      setAvdanyuError(getErrorMessage(err))
    }
  }

  const addScrapedTag = () => {
    const name = scrapedTagSearch.trim()
    if (!name || tagOptionsLoading) return
    addDraftSelection(
      name,
      matchingScrapedTagOption,
      setCreatedScrapedTags,
      setSelectedScrapedTagIds
    )
    setScrapedTagSearch('')
  }

  const addCustomTag = (value = tagSearch) => {
    const name = value.trim()
    if (!name) return
    addDraftSelection(name, matchingUserTagOption, setCreatedUserTags, setSelectedTagIds)
    setTagSearch('')
  }

  const handleRefreshTitle = async (thinking) => {
    if (!item?.id || !title.trim() || saving || deleting || translating) return
    setTranslationMode(thinking ? 'thinking' : 'default')
    setError('')
    const sourceTitle = title.trim()
    try {
      const result = await translateJavTitle(item.id, {
        title: sourceTitle,
        thinking,
      })
      setZhTitle(result.zh_title)
      setRefreshedTitle(sourceTitle)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setTranslationMode('')
    }
  }

  const fillFromAssistant = (info) => {
    setError('')
    if (info.title && info.title !== title.trim()) {
      setTitle(info.title)
      setZhTitle('')
      setRefreshedTitle(null)
    }
    if (info.release_date) setReleaseDate(info.release_date)
    if (info.duration_min) setDurationMin(info.duration_min)
    if (info.cover_url) setCoverUrl(info.cover_url)
    if (info.is_uncensored) setMovieType(info.is_uncensored)

    const selectNames = (names, options, addOptions, select, aliases) => {
      const { ids, drafts } = matchJavEditNames(options, names, aliases)
      if (drafts.length) addOptions((current) => mergeOptionsById(current, drafts))
      select(ids)
    }
    if (info.studio) {
      selectNames(
        [info.studio],
        mergedStudioOptions,
        setStudioOptions,
        ([id]) => setSelectedStudioId(id),
        studioAliases
      )
      setStudioSearch('')
    }
    if (info.series) {
      selectNames(
        [info.series],
        mergedSeriesOptions,
        setSeriesOptions,
        ([id]) => setSelectedSeriesId(id),
        seriesAliases
      )
      setSeriesSearch('')
    }
    if (info.actors?.length) {
      selectNames(
        info.actors,
        mergedIdolOptions,
        setCreatedIdols,
        setSelectedIdolIds,
        javEditIdolNames
      )
      setIdolSearch('')
    }
    if (info.tags?.length) {
      selectNames(
        info.tags,
        mergedScrapedTagOptions,
        setCreatedScrapedTags,
        setSelectedScrapedTagIds,
        javEditScrapedTagNames
      )
      setScrapedTagSearch('')
    }
  }

  const handleSave = async () => {
    if (saving || deleting || translating) return
    if (!item?.id) {
      setError(zh('缺少 JAV ID', 'Missing JAV ID'))
      return
    }
    const duration = durationMin === '' ? 0 : Math.floor(Number(durationMin))
    if (!Number.isFinite(duration) || duration < 0) {
      setError(zh('时长必须是非负数字', 'Duration must be a non-negative number'))
      return
    }
    setSaving(true)
    setError('')
    const trimmedCoverUrl = coverUrl.trim()
    try {
      const idols = splitJavEditSelection(selectedIdolIds)
      const customTags = splitJavEditSelection(selectedTagIds)
      const tags = splitJavEditSelection(selectedScrapedTagIds)
      const studio = splitJavEditSelection([selectedStudioId])
      const series = splitJavEditSelection([selectedSeriesId])
      const payload = {
        title: title.trim(),
        ...(zhTitle.trim() !== (item?.zh_title || '').trim() || refreshedTitle === title.trim()
          ? { zh_title: zhTitle.trim() }
          : {}),
        ...(trimmedCoverUrl ? { cover_url: trimmedCoverUrl } : {}),
        tag_ids: customTags.ids,
        ...(customTags.names.length ? { tag_names: customTags.names } : {}),
        idol_ids: idols.ids,
        ...(idols.names.length ? { idol_names: idols.names } : {}),
        actor_ids: selectedActorIds.map((id) => Number(id)).filter(Boolean),
        scraped_tag_ids: tags.ids,
        ...(tags.names.length ? { scraped_tag_names: tags.names } : {}),
        ...(studio.names.length
          ? { studio_name: studio.names[0] }
          : { studio_id: studio.ids[0] || 0 }),
        ...(series.names.length
          ? { series_name: series.names[0] }
          : { series_id: series.ids[0] || 0 }),
        ...(movieType !== originalMovieType
          ? { is_uncensored: movieType === '' ? null : movieType === 'true' }
          : {}),
        release_date: releaseDate,
        duration_min: duration,
      }
      // 保存走 store：改名/改标签后这张卡可能不再命中当前筛选，列表要重新对齐
      const updated = await useStore.getState().saveJavItem(item.id, payload)
      void loadJavTags?.({ force: true })
      const resolveLinkedActors = (gender) => {
        const ids = gender === ACTOR_GENDER_MALE ? payload.actor_ids : idols.ids
        const candidates = gender === ACTOR_GENDER_MALE ? mergedActorOptions : mergedIdolOptions
        const fromResponse = Array.isArray(updated?.idols) ? updated.idols : []
        return ids.map((id) => {
          const source =
            fromResponse.find((entry) => Number(entry?.id) === id) ||
            candidates.find((entry) => Number(entry?.id) === id)
          return { ...(source || {}), id, gender }
        })
      }
      const normalizedUpdated = {
        ...updated,
        idols: [
          ...resolveLinkedActors(ACTOR_GENDER_FEMALE),
          ...resolveLinkedActors(ACTOR_GENDER_MALE),
        ],
        ...(customTags.ids.length === 0 &&
        tags.ids.length === 0 &&
        !Array.isArray(updated?.tags)
          ? { tags: [] }
          : {}),
        ...(studio.ids.length ? {} : { studio_id: null, studio: null }),
        ...(series.ids.length ? {} : { series_id: null, series: null }),
      }
      onSaved?.(normalizedUpdated, Boolean(trimmedCoverUrl))
    } catch (err) {
      const message = getErrorMessage(err)
      setError(
        trimmedCoverUrl ? zh(`${message}。请重试。`, `${message}. Please try again.`) : message
      )
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!item?.id || saving || deleting || translating) return
    if (
      !window.confirm(
        zh(
          `确定删除“${code}”的吗？视频文件、视频截图及相关视频记录都会被删除。`,
          `Delete videos for “${code}”? Video files, video screenshots and related video records will be deleted.`
        )
      )
    )
      return
    setDeleting(true)
    setError('')
    try {
      const result = await deleteJavVideos(item.id)
      onDeleted?.(item.id, result.video_ids || [])
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setDeleting(false)
    }
  }

  const hasDrafts = [
    ...selectedIdolIds,
    ...selectedTagIds,
    ...selectedScrapedTagIds,
    selectedStudioId,
    selectedSeriesId,
  ].some(isJavEditDraft)
  const creatingOption =
    creatingIdol || creatingScrapedTag || creatingUserTag || deleting || translating
  const translationEnabled = useStore((state) => preferChineseTitle(state.config))
  const translationActions = !translationEnabled
    ? []
    : [
        { mode: 'default', label: zh('快速重新翻译', 'Quick retranslation'), thinking: false },
        {
          mode: 'thinking',
          label: zh('重新推理翻译', 'Retranslate with reasoning'),
          thinking: true,
        },
      ]

  return (
    <AppModal
      ariaLabel={zh('编辑 JAV 信息', 'Edit JAV info')}
      className="p-4"
      closeDisabled={saving || creatingOption}
      contentClassName="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-lg bg-white dark:bg-ui-surface shadow-2xl"
      onClose={onClose}
      zIndex={1600}
    >
      <div className="mb-4 flex items-center gap-2 px-5 pt-5">
        <div className="shrink-0">
          <div className="text-base font-semibold text-gray-900 dark:text-ui-text">
            {zh('编辑 JAV', 'Edit JAV')}
          </div>
        </div>
        {code ? (
          <div className="max-w-[50%] truncate text-xs font-medium text-gray-700 dark:text-ui-secondary">
            {code}
          </div>
        ) : null}
        <button
          type="button"
          className="ml-auto rounded px-2 py-1 text-xl leading-none text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-ui-faint dark:hover:bg-ui-hover dark:hover:text-ui-text"
          onClick={onClose}
          disabled={saving || creatingOption}
          aria-label={zh('关闭', 'Close')}
        >
          ×
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-5">
        <BrowserScrapePanel
          code={code}
          disabled={saving || creatingOption || optionsLoading || tagOptionsLoading}
          onFill={fillFromAssistant}
          editing
        />
        {hasDrafts ? (
          <p className="text-xs text-emerald-700 dark:text-emerald-300" role="status">
            {zh(
              '标为“新增”的项目将在保存时创建，取消后丢弃。',
              'New items are created on save and discarded on cancel.'
            )}
          </p>
        ) : null}
        <div>
          <label
            className="block text-[13px] font-semibold text-black dark:text-ui-text"
            htmlFor={`jav-title-${item?.id || 'new'}`}
          >
            {zh('标题', 'Title')}
          </label>
          <textarea
            id={`jav-title-${item?.id || 'new'}`}
            rows={2}
            value={title}
            onChange={(event) => {
              const nextTitle = event.target.value
              setTitle(nextTitle)
              if (refreshedTitle !== null && nextTitle.trim() !== refreshedTitle) {
                setZhTitle('')
                setRefreshedTitle(null)
              }
              if (error) setError('')
            }}
            className="form-field mt-2 w-full resize-y rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            disabled={saving || translating}
          />
        </div>
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label
              className="block text-[13px] font-semibold text-black dark:text-ui-text"
              htmlFor={`jav-zh-title-${item?.id || 'new'}`}
            >
              {zh('中文标题', 'Chinese title')}
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {translationActions.map(({ mode, label, thinking }) => {
                const active = translationMode === mode
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => void handleRefreshTitle(thinking)}
                    disabled={
                      !item?.id ||
                      !title.trim() ||
                      saving ||
                      creatingOption ||
                      reasoning === 'unknown' ||
                      (!thinking && reasoning === 'always')
                    }
                    title={
                      !thinking && reasoning === 'always'
                        ? zh('此模型无法关闭推理', 'This model cannot disable reasoning')
                        : thinking && reasoning === 'none'
                          ? zh(
                              '此模型不支持推理，将使用快速翻译',
                              'This model does not reason; using quick translation'
                            )
                          : undefined
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-gray-300 px-2 py-1 text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover"
                  >
                    <RefreshOutlinedIcon
                      className={active ? 'animate-spin' : ''}
                      sx={{ fontSize: 15 }}
                    />
                    {active ? zh('翻译中…', 'Translating…') : label}
                  </button>
                )
              })}
            </div>
          </div>
          <textarea
            id={`jav-zh-title-${item?.id || 'new'}`}
            rows={2}
            value={zhTitle}
            onChange={(event) => {
              setZhTitle(event.target.value)
              setRefreshedTitle(null)
              if (error) setError('')
            }}
            className="form-field mt-2 w-full resize-y rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            disabled={saving || translating}
          />
          <p className="mt-1 text-xs text-gray-500 dark:text-ui-faint">
            {zh(
              '使用当前原标题重新翻译，保存后生效。',
              'Translate the current original title again; save to apply.'
            )}
          </p>
        </div>
        <div>
          <label
            className="block text-[13px] font-semibold text-black dark:text-ui-text"
            htmlFor={`jav-cover-url-${item?.id || 'new'}`}
          >
            {zh('封面链接', 'Cover URL')}
          </label>
          <input
            id={`jav-cover-url-${item?.id || 'new'}`}
            type="url"
            value={coverUrl}
            onChange={(event) => {
              setCoverUrl(event.target.value)
              if (error) setError('')
            }}
            placeholder="https://..."
            className="form-field mt-2 w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            disabled={saving}
          />
          <div className="mt-1 text-xs text-gray-500 dark:text-ui-faint">
            {zh(
              '当封面缺失或显示错误时，可手动输入封面图片链接；保存后会自动下载到本地并完成更新。',
              'If the cover is missing or incorrect, enter an image URL; saving downloads it locally and updates the cover.'
            )}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block text-[13px] font-semibold text-black dark:text-ui-text">
            {zh('发行日期', 'Release date')}
            <input
              type="date"
              value={releaseDate}
              onChange={(event) => setReleaseDate(event.target.value)}
              className="form-field mt-2 w-full rounded-md border border-gray-300 px-3 py-2 text-sm font-medium text-gray-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              disabled={saving}
            />
          </label>
          <label className="block text-[13px] font-semibold text-black dark:text-ui-text">
            {zh('时长（分钟）', 'Duration (min)')}
            <input
              type="number"
              min="0"
              step="1"
              value={durationMin}
              onChange={(event) => setDurationMin(event.target.value)}
              className="form-field mt-2 w-full rounded-md border border-gray-300 px-3 py-2 text-sm font-medium text-gray-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              disabled={saving}
            />
          </label>
          <label className="block text-[13px] font-semibold text-black dark:text-ui-text">
            {zh('影片类型', 'Movie type')}
            <select
              className="form-field mt-2 w-full rounded-md border border-gray-300 px-3 py-2 text-sm font-medium text-gray-900 dark:text-ui-text"
              value={movieType}
              disabled={saving}
              onChange={(event) => setMovieType(event.target.value)}
            >
              <option value="true">{zh('无码', 'Uncensored')}</option>
              <option value="false">{zh('有码', 'Censored')}</option>
              <option value="">{zh('未知', 'Unknown')}</option>
            </select>
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <JavEditDropdown
            label={zh('片商', 'Studio')}
            selectedId={selectedStudioId}
            options={visibleStudioOptions}
            search={studioSearch}
            onSearchChange={setStudioSearch}
            onSelect={setSelectedStudioId}
            match={findJavEditOptionByName(mergedStudioOptions, studioSearch, studioAliases)}
            onCreate={(option) => setStudioOptions((current) => [...current, option])}
            open={studioDropdownOpen}
            onOpenChange={setStudioDropdownOpen}
            emptyLabel={zh('无片商', 'No studio')}
            searchPlaceholder={zh('搜索已有片商', 'Search existing studios')}
            disabled={saving || optionsLoading}
          />
          <JavEditDropdown
            label={zh('系列', 'Series')}
            selectedId={selectedSeriesId}
            options={visibleSeriesOptions}
            getOptionLabel={(series) => getSeriesDisplayName(series, translateSeries)}
            search={seriesSearch}
            onSearchChange={setSeriesSearch}
            onSelect={setSelectedSeriesId}
            match={findJavEditOptionByName(mergedSeriesOptions, seriesSearch, seriesAliases)}
            onCreate={(option) => setSeriesOptions((current) => [...current, option])}
            open={seriesDropdownOpen}
            onOpenChange={setSeriesDropdownOpen}
            emptyLabel={zh('无系列', 'No series')}
            searchPlaceholder={zh('搜索已有系列', 'Search existing series')}
            disabled={saving || optionsLoading}
          />
        </div>
        <ActorPicker
          pickerRef={idolPickerRef}
          title={zh('女优', 'Idols')}
          terms={femaleTerms}
          selectedOptions={selectedIdolOptions}
          availableOptions={availableIdolOptions}
          saving={saving}
          creating={creatingIdol}
          optionsLoading={optionsLoading}
          pickerOpen={idolPickerOpen}
          onTogglePicker={toggleIdolPicker}
          onClosePicker={closeIdolPicker}
          search={idolSearch}
          onSearchChange={setIdolSearch}
          onCreate={addIdol}
          matchingOption={matchingIdolOption}
          onRemove={(id) => toggleIdol(id, false)}
          onSelect={(id) => toggleIdol(id, true)}
          preferChineseName={preferChineseName}
        />
        <ActorPicker
          pickerRef={actorPickerRef}
          title={zh('男优', 'Actors')}
          terms={maleTerms}
          selectedOptions={selectedActorOptions}
          availableOptions={availableActorOptions}
          saving={saving}
          creating={creatingActor}
          optionsLoading={actorOptionsLoading}
          pickerOpen={actorPickerOpen}
          onTogglePicker={toggleActorPicker}
          onClosePicker={closeActorPicker}
          search={actorSearch}
          onSearchChange={setActorSearch}
          onCreate={addActor}
          matchingOption={matchingActorOption}
          onRemove={(id) => toggleActor(id, false)}
          onSelect={(id) => toggleActor(id, true)}
          preferChineseName={preferChineseName}
          onLookup={handleAvdanyuLookup}
          lookupLoading={avdanyuLoading}
          lookupCandidates={avdanyuCandidates}
          onLookupAdd={handleAvdanyuAdd}
          lookupError={avdanyuError}
        />
        {optionsError ? (
          <div className="text-sm text-red-600 dark:text-red-300">{optionsError}</div>
        ) : null}
        <div ref={scrapedTagPickerRef}>
          <div className="text-[13px] font-semibold text-black dark:text-ui-text">
            {zh('刮削标签', 'Scraped tags')}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {selectedScrapedTagOptions.map((tag) => (
              <SelectedChip
                id={tag.id}
                key={tag.id}
                label={getJavTagDisplayName(tag, showSimplifiedTags)}
                disabled={saving}
                compact
                onRemove={() =>
                  setSelectedScrapedTagIds((current) =>
                    current.filter((id) => id !== String(tag.id))
                  )
                }
              />
            ))}
            <button
              type="button"
              className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover"
              onClick={() => {
                setScrapedTagPickerOpen((current) => !current)
                setIdolPickerOpen(false)
                setTagPickerOpen(false)
                setIdolSearch('')
                setTagSearch('')
              }}
              disabled={saving || creatingScrapedTag}
              title={zh('新增刮削标签', 'Add scraped tag')}
              aria-label={zh('新增刮削标签', 'Add scraped tag')}
            >
              <AddIcon sx={{ fontSize: 13 }} />
            </button>
          </div>
          {scrapedTagPickerOpen ? (
            <div className="mt-2 rounded-md border border-gray-200 p-2 dark:border-ui-border">
              <div className="mb-2 flex items-center gap-2">
                <SearchInput
                  type="text"
                  value={scrapedTagSearch}
                  onChange={(event) => setScrapedTagSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                    event.preventDefault()
                    void addScrapedTag()
                  }}
                  placeholder={zh('搜索或输入刮削标签', 'Search or enter a scraped tag')}
                  className="form-field min-w-0 flex-1 rounded border border-gray-300 px-2 py-1.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  disabled={saving || creatingScrapedTag || tagOptionsLoading}
                />
                <button
                  type="button"
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-gray-300 px-2 py-1.5 text-xs text-gray-700 hover:bg-gray-50 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover"
                  onClick={() => {
                    setScrapedTagSearch('')
                    setScrapedTagPickerOpen(false)
                  }}
                >
                  <CloseOutlinedIcon sx={{ fontSize: 14 }} />
                  {zh('完成', 'Done')}
                </button>
              </div>
              <div className="max-h-40 overflow-y-auto">
                {!tagOptionsLoading && scrapedTagSearch.trim() && !matchingScrapedTagOption ? (
                  <button
                    type="button"
                    className="mb-1 flex w-full items-center gap-1 rounded bg-blue-50 px-2 py-1.5 text-left text-sm text-ui-primary-hover hover:bg-blue-100 dark:bg-ui-blue-surface dark:text-blue-300 dark:hover:bg-ui-blue-hover"
                    onClick={() => void addScrapedTag()}
                    disabled={saving || creatingScrapedTag}
                  >
                    <AddIcon sx={{ fontSize: 15 }} />
                    {creatingScrapedTag
                      ? zh('创建中...', 'Creating...')
                      : zh(
                          `新建“${scrapedTagSearch.trim()}”`,
                          `Create “${scrapedTagSearch.trim()}”`
                        )}
                  </button>
                ) : null}
                {tagOptionsLoading ? (
                  <div className="px-2 py-1 text-sm text-gray-500 dark:text-ui-faint">
                    {zh('加载中...', 'Loading...')}
                  </div>
                ) : availableScrapedTagOptions.length === 0 && !scrapedTagSearch.trim() ? (
                  <div className="px-2 py-1 text-sm text-gray-500 dark:text-ui-faint">
                    {zh('暂无可添加刮削标签', 'No scraped tags to add')}
                  </div>
                ) : (
                  availableScrapedTagOptions.map((tag) => (
                    <button
                      key={`${tag.id}-${tag.name}`}
                      type="button"
                      className="flex w-full items-center gap-3 rounded px-2 py-1.5 text-left text-sm text-gray-800 hover:bg-gray-50 dark:text-ui-text dark:hover:bg-ui-hover"
                      onClick={() =>
                        setSelectedScrapedTagIds((current) =>
                          Array.from(new Set([...current, String(tag.id)]))
                        )
                      }
                      disabled={saving}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {getJavTagDisplayName(tag, showSimplifiedTags)}
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-gray-400 dark:text-ui-faint">
                        {javEditWorkCountLabel(tag?.count)}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          ) : null}
        </div>
        <div ref={tagPickerRef}>
          <div className="text-[13px] font-semibold text-black dark:text-ui-text">
            {zh('自定义标签', 'Custom tags')}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {selectedTagOptions.map((tag) => (
              <SelectedChip
                id={tag.id}
                key={`${tag.id}-${tag.provider || 0}`}
                label={tag.name}
                disabled={saving}
                compact
                onRemove={() => toggleTag(tag.id, false)}
              />
            ))}
            <button
              type="button"
              className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover"
              onClick={() => {
                setTagPickerOpen((current) => !current)
                setIdolPickerOpen(false)
                setScrapedTagPickerOpen(false)
                setIdolSearch('')
                setScrapedTagSearch('')
              }}
              disabled={saving || creatingUserTag}
              title={zh('新增自定义标签', 'Add custom tag')}
              aria-label={zh('新增自定义标签', 'Add custom tag')}
            >
              <AddIcon sx={{ fontSize: 13 }} />
            </button>
          </div>
          {tagPickerOpen ? (
            <div className="mt-2 rounded-md border border-gray-200 p-2 dark:border-ui-border">
              <div className="mb-2 flex items-center gap-2">
                <SearchInput
                  type="text"
                  value={tagSearch}
                  onChange={(event) => setTagSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                    event.preventDefault()
                    void addCustomTag()
                  }}
                  placeholder={zh('搜索或输入自定义标签', 'Search or enter a custom tag')}
                  className="form-field min-w-0 flex-1 rounded border border-gray-300 px-2 py-1.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  disabled={saving || creatingUserTag}
                />
                <button
                  type="button"
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-gray-300 px-2 py-1.5 text-xs text-gray-700 hover:bg-gray-50 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover"
                  onClick={() => {
                    setTagSearch('')
                    setTagPickerOpen(false)
                  }}
                >
                  <CloseOutlinedIcon sx={{ fontSize: 14 }} />
                  {zh('完成', 'Done')}
                </button>
              </div>
              <div className="max-h-40 overflow-y-auto">
                {tagSearch.trim() && !matchingUserTagOption ? (
                  <button
                    type="button"
                    className="mb-1 flex w-full items-center gap-1 rounded bg-blue-50 px-2 py-1.5 text-left text-sm text-ui-primary-hover hover:bg-blue-100 disabled:cursor-wait disabled:opacity-60 dark:bg-ui-blue-surface dark:text-blue-300 dark:hover:bg-ui-blue-hover"
                    onClick={() => void addCustomTag()}
                    disabled={saving || creatingUserTag}
                  >
                    <AddIcon sx={{ fontSize: 15 }} />
                    {creatingUserTag
                      ? zh('创建中...', 'Creating...')
                      : zh(`新建“${tagSearch.trim()}”`, `Create “${tagSearch.trim()}”`)}
                  </button>
                ) : null}
                {availableTagOptions.length === 0 && !tagSearch.trim() ? (
                  <div className="px-2 py-1 text-sm text-gray-500 dark:text-ui-faint">
                    {zh('暂无可添加标签', 'No tags to add')}
                  </div>
                ) : (
                  availableTagOptions.map((tag) => (
                    <button
                      key={`${tag.id}-${tag.provider || 0}`}
                      type="button"
                      className="flex w-full items-center gap-3 rounded px-2 py-1.5 text-left text-sm text-gray-800 hover:bg-gray-50 dark:text-ui-text dark:hover:bg-ui-hover"
                      onClick={() => toggleTag(tag.id, true)}
                      disabled={saving}
                    >
                      <span className="min-w-0 flex-1 truncate">{tag.name}</span>
                      <span className="shrink-0 text-xs tabular-nums text-gray-400 dark:text-ui-faint">
                        {javEditWorkCountLabel(tag?.count)}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          ) : null}
        </div>
        {error ? <div className="text-sm text-red-600 dark:text-red-300">{error}</div> : null}
      </div>
      <div className="flex justify-end gap-2 border-t border-gray-200 p-5 dark:border-ui-border">
        <button
          type="button"
          className="mr-auto rounded-md border border-red-300 px-4 py-2 text-sm text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950"
          onClick={handleDelete}
          disabled={!item?.id || saving || creatingOption}
        >
          {deleting ? zh('删除中...', 'Deleting...') : zh('删除', 'Delete')}
        </button>
        <button
          type="button"
          className="rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 dark:border-ui-border dark:text-ui-secondary dark:hover:bg-ui-hover"
          onClick={onClose}
          disabled={saving || creatingOption}
        >
          {zh('取消', 'Cancel')}
        </button>
        <button
          type="button"
          className={`rounded-md px-4 py-2 text-sm font-medium text-white ${
            saving ? 'cursor-wait bg-blue-400' : 'bg-ui-primary hover:bg-ui-primary-hover'
          }`}
          onClick={handleSave}
          disabled={saving || creatingOption}
        >
          {saving ? zh('保存中...', 'Saving...') : zh('保存', 'Save')}
        </button>
      </div>
    </AppModal>
  )
}
