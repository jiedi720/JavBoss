import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import AppModal from '@/shared/ui/AppModal'
import { apiFetch, apiError, jsonHeaders } from '@/api/client'
import { CircularProgress, IconButton, Menu, MenuItem } from '@mui/material'
import SaveRoundedIcon from '@mui/icons-material/SaveRounded'
import CheckRoundedIcon from '@mui/icons-material/CheckRounded'
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded'
import { zh } from '@/utils/i18n'
import { getErrorMessage } from '@/utils/errors'

// The table always lists every scrapable field, in this order, even before a
// source has answered.
// Human-readable rendering for the "was: ..." hint on changed rows.
function formatStoredValue(key, value) {
  if (value === null || value === undefined || value === '') return '—'
  if (key === 'release_unix') {
    const seconds = Number(value)
    if (!Number.isFinite(seconds) || seconds <= 0) return '—'
    return new Date(seconds * 1000).toLocaleDateString('zh-CN', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).replace(/\//g, '-')
  }
  if (key === 'duration_min') {
    const minutes = Number(value)
    return Number.isFinite(minutes) && minutes > 0 ? `${minutes} 分钟` : '—'
  }
  if (key === 'is_uncensored') return value ? zh('无码', 'Uncensored') : zh('有码', 'Censored')
  return previewFieldValue(value)
}

// Current library values, used to mark scraped rows as new or changed.
function nameList(value) {
  if (!Array.isArray(value)) return []
  return value
    .map((entry) => (typeof entry === 'string' ? entry : entry?.name || ''))
    .filter(Boolean)
}

// Samples from different sources carry different filenames for the same shots,
// so compare the numbering inside the name instead of the whole URL.
function sampleKey(url) {
  const name = String(url || '').split(/[?#]/)[0].split('/').pop() || ''
  const match = name.match(/(\d+)(?=\.[a-z0-9]+$)/i)
  return match ? match[1] : name.toLowerCase()
}

function sampleList(value) {
  if (!Array.isArray(value)) return []
  return value
    .map((entry) => sampleKey(entry?.detail_url || entry?.thumbnail_url || ''))
    .filter(Boolean)
}

function normalizeSet(list) {
  return [...new Set(list.map((item) => String(item).trim()).filter(Boolean))].sort()
}

function sameValue(a, b) {
  if (Array.isArray(a) || Array.isArray(b)) {
    const left = normalizeSet(Array.isArray(a) ? a : [])
    const right = normalizeSet(Array.isArray(b) ? b : [])
    return left.length === right.length && left.every((entry, index) => entry === right[index])
  }
  if (typeof a === 'number' || typeof b === 'number') return Number(a || 0) === Number(b || 0)
  return String(a ?? '').trim() === String(b ?? '').trim()
}

function isEmptyValue(value) {
  if (value === null || value === undefined) return true
  if (Array.isArray(value)) return value.length === 0
  if (typeof value === 'number') return value <= 0
  return String(value).trim() === ''
}

// Short, readable summary of a scraped value for the inline result note.
function previewFieldValue(value) {
  if (Array.isArray(value)) {
    const names = value
      .map((entry) => (typeof entry === 'string' ? entry : entry?.name || ''))
      .filter(Boolean)
    if (!names.length) return '（空）'
    return names.length > 8 ? `${names.slice(0, 8).join('、')} 等 ${names.length} 项` : names.join('、')
  }
  if (value === null || value === undefined || value === '') return '（空）'
  const text = String(value).replace(/\s+/g, ' ').trim()
  return text.length > 90 ? `${text.slice(0, 90)}…` : text
}

const FIELD_ORDER = [
  'title',
  'zh_title',
  'description',
  'studio',
  'series',
  'release_unix',
  'duration_min',
  'is_uncensored',
  'actors',
  'male_actors',
  'tags',
  'cover',
  'sample_images',
]

// A per-field rescrape that finds nothing has to say so: the row would
// otherwise just stop spinning and keep its old empty value.
function noDataWarning(key) {
  if (key === 'male_actors') {
    return zh(
      'JavDB 和 macho-av 都没有给出男优（老片或多人作品常见），本次没有可写入的数据',
      'Neither JavDB nor macho-av lists a male cast for this title; nothing to save'
    )
  }
  const label = FIELD_LABELS[key]?.[0] || key
  const labelEn = FIELD_LABELS[key]?.[1] || key
  return zh(
    `没有找到${label}：这次的数据源没有返回这一项`,
    `No ${labelEn} found: the source returned none this time`
  )
}

const FIELD_LABELS = {
  title: ['标题', 'Title'],
  zh_title: ['中文标题', 'Chinese title'],
  description: ['简介', 'Synopsis'],
  studio: ['制作', 'Studio'],
  series: ['系列', 'Series'],
  release_unix: ['发行日期', 'Release'],
  duration_min: ['时长', 'Duration'],
  is_uncensored: ['马赛克', 'Censorship'],
  actors: ['女优', 'Actresses'],
  male_actors: ['男优', 'Male actors'],
  tags: ['标签', 'Tags'],
  cover: ['封面', 'Cover'],
  sample_images: ['剧照', 'Screenshots'],
}

const SINGLE_WRITABLE = new Set([
  'title',
  'zh_title',
  'description',
  'studio',
  'series',
  'release_unix',
  'duration_min',
  'is_uncensored',
  'actors',
  'male_actors',
  'tags',
  'cover',
  'sample_images',
])

const SOURCE_TONES = {
  dmm: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300',
  mgstage: 'bg-indigo-500/20 text-indigo-700 dark:text-indigo-300',
  javbus: 'bg-sky-500/20 text-sky-700 dark:text-sky-300',
  javdb: 'bg-amber-500/20 text-amber-700 dark:text-amber-300',
  avmoo: 'bg-rose-500/20 text-rose-700 dark:text-rose-300',
  avsox: 'bg-orange-500/20 text-orange-700 dark:text-orange-300',
  faleno: 'bg-fuchsia-500/20 text-fuchsia-700 dark:text-fuchsia-300',
}

// Dmm rather than dmm, matching how the sites spell themselves.
function displaySource(source) {
  const text = String(source || '')
  if (!text) return ''
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function sourceTone(source) {
  return (
    SOURCE_TONES[String(source || '').toLowerCase()] ||
    'bg-zinc-500/20 text-zinc-600 dark:text-zinc-300'
  )
}

function hasValue(value) {
  if (value === null || value === undefined) return false
  if (typeof value === 'string') return value.trim() !== ''
  if (Array.isArray(value)) return value.length > 0
  if (typeof value === 'number') return value !== 0
  return true
}

function formatDate(unix) {
  if (!unix || unix <= 0) return ''
  const d = new Date(unix * 1000)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function renderValue(field) {
  const { key, value } = field
  if (!hasValue(value)) {
    return <span className="text-zinc-400 dark:text-ui-faint">—</span>
  }
  if (key === 'release_unix') return formatDate(value) || '—'
  if (key === 'duration_min') return `${value} ${zh('分钟', 'min')}`
  if (key === 'is_uncensored') return value ? zh('无码', 'Uncensored') : zh('有码', 'Censored')
  if (key === 'sample_images') {
    if (Array.isArray(value)) {
      if (value.length === 0) return <span className="text-zinc-400 dark:text-ui-faint">—</span>
      return (
        <div className="flex flex-wrap gap-1.5">
          {value.map((image, index) => {
            const detail = image?.detail_url || image?.thumbnail_url || ''
            const thumb = image?.thumbnail_url || image?.detail_url || ''
            return (
              <a
                key={`${thumb}-${index}`}
                href={detail || thumb}
                target="_blank"
                rel="noreferrer noopener"
                className="block overflow-hidden rounded border border-zinc-200 dark:border-ui-border"
                title={zh(`第 ${index + 1} 张`, `Image ${index + 1}`)}
              >
                <img src={detail || thumb} alt="" loading="lazy" className="h-24 w-36 object-cover" />
              </a>
            )
          })}
        </div>
      )
    }
    return `${value} ${zh('张', 'items')}`
  }
  if (key === 'cover') {
    return (
      <a
        href={value}
        target="_blank"
        rel="noreferrer noopener"
        className="inline-flex items-center gap-2"
      >
        <img src={value} alt="" className="h-16 w-11 rounded object-cover" />
        <span className="break-all text-[11px] underline decoration-dotted">
          {zh('查看', 'Open')}
        </span>
      </a>
    )
  }
  if (Array.isArray(value)) {
    return (
      <div className="flex flex-wrap gap-1">
        {value.map((entry, index) => (
          <span
            key={`${entry}-${index}`}
            className="rounded bg-zinc-500/10 px-1.5 py-0.5 text-[11px] text-zinc-700 dark:text-zinc-300"
          >
            {entry}
          </span>
        ))}
      </div>
    )
  }
  if (key === 'description') {
    return (
      <p className="max-h-40 overflow-y-auto whitespace-pre-line text-[12px] leading-5">{value}</p>
    )
  }
  return <span className="break-all">{value}</span>
}

export default function JavRescrapeModal({ open, item, onClose, onApplied }) {
  const [loading, setLoading] = useState(false)
  const [applying, setApplying] = useState(false)
  const [error, setError] = useState('')
  const [data, setData] = useState(null)
  const [savingField, setSavingField] = useState(null)
  const [savedField, setSavedField] = useState(null)
  const [scrapingField, setScrapingField] = useState(null)
  const [fieldNote, setFieldNote] = useState('')
  const [fieldWarnings, setFieldWarnings] = useState({})
  // A single-field run pushes its own lines into the log panel; data.logs still
  // holds the last full walk and must not hide them.
  const [liveMode, setLiveMode] = useState(false)
  // A single-field run must not inherit the full walk's "metadata ready" line.
  const [fieldRun, setFieldRun] = useState(false)
  const [liveLogs, setLiveLogs] = useState([])
  const [liveFields, setLiveFields] = useState({})
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [activeSource, setActiveSource] = useState('')
  const [snapshots, setSnapshots] = useState(null)
  const [snapshotLoading, setSnapshotLoading] = useState(false)
  const [viewingSnapshot, setViewingSnapshot] = useState(null)

  const itemId = item?.id

  const runPreview = useCallback(async (source = '') => {
    if (!itemId) return
    setLoading(true)
    setError('')
    setLiveMode(false)
    setFieldRun(false)
    setData(null)
    setLiveLogs([])
    setLiveFields({})
    setProgress({ done: 0, total: 0 })
    setActiveSource('')
    try {
      const sourceQuery = source ? `?source=${encodeURIComponent(source)}` : ''
      const res = await apiFetch(`/jav/items/${itemId}/rescrape/stream${sourceQuery}`, {
        method: 'POST',
      })
      if (!res.ok) throw await apiError(res)
      if (!res.body) throw new Error('streaming is not supported in this browser')
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let finished = false
      while (!finished) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let split = buffer.indexOf('\n')
        while (split >= 0) {
          const line = buffer.slice(0, split).trim()
          buffer = buffer.slice(split + 1)
          split = buffer.indexOf('\n')
          if (!line) continue
          let event
          try {
            event = JSON.parse(line)
          } catch {
            continue
          }
          if (event.type === 'start') {
            setActiveSource(event.source)
            setProgress({ done: event.index - 1, total: event.total || 0 })
          } else if (event.type === 'result') {
            setLiveLogs((prev) => [...prev, event])
            setProgress({ done: event.index || 0, total: event.total || 0 })
            setActiveSource('')
            if (Array.isArray(event.values) && event.values.length > 0) {
              setLiveFields((prev) => {
                const next = { ...prev }
                for (const entry of event.values) {
                  next[entry.key] = { value: entry.value, source: event.source }
                }
                return next
              })
            }
          } else if (event.type === 'done') {
            setData(event.payload)
            setActiveSource('')
            finished = true
          } else if (event.type === 'error') {
            setError(event.message || zh('刮削失败', 'Scrape failed'))
            finished = true
          }
        }
      }
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setLoading(false)
      setActiveSource('')
    }
  }, [itemId])

  // Opening the dialog shows the last stored run instead of hitting the sites
  // again; the "rescrape" button is what actually re-walks the sources.
  const openOrResume = useCallback(async () => {
    if (!itemId) return
    setSnapshotLoading(true)
    try {
      const res = await apiFetch(`/jav/items/${itemId}/rescrape/snapshots`)
      if (res.ok) {
        const payload = await res.json()
        const items = Array.isArray(payload?.items) ? payload.items : []
        if (items.length > 0) {
          const latest = items[0]
          const detailRes = await apiFetch(`/jav/items/${itemId}/rescrape/snapshots/${latest.id}`)
          if (detailRes.ok) {
            const detail = await detailRes.json()
            setData(detail)
            setLiveLogs(detail.logs || [])
            setViewingSnapshot(latest)
            setLoading(false)
            return
          }
        }
      }
    } catch {
      // Fall through to a fresh walk.
    } finally {
      setSnapshotLoading(false)
    }
    runPreview()
  }, [itemId, runPreview])
  const [rescrapeMenuAnchor, setRescrapeMenuAnchor] = useState(null)
  const handleRescrape = useCallback((source = '') => {
    setRescrapeMenuAnchor(null)
    setViewingSnapshot(null)
    setSnapshots(null)
    runPreview(source)
  }, [runPreview])
  useEffect(() => {
    if (!open) {
      setData(null)
      setError('')
      setLiveLogs([])
      setLiveFields({})
      setViewingSnapshot(null)
      setSnapshots(null)
      return
    }
    openOrResume()
  }, [open, openOrResume])

  const openSnapshots = async () => {
    if (!itemId || snapshotLoading) return
    setSnapshotLoading(true)
    setError('')
    try {
      const res = await apiFetch(`/jav/items/${itemId}/rescrape/snapshots`)
      if (!res.ok) throw await apiError(res)
      const payload = await res.json()
      setSnapshots(payload.items || [])
    } catch (err) {
      setError(getErrorMessage(err))
      setSnapshots([])
    } finally {
      setSnapshotLoading(false)
    }
  }
  const loadSnapshot = async (snapshotId) => {
    if (!itemId) return
    setSnapshotLoading(true)
    setError('')
    try {
      const res = await apiFetch(`/jav/items/${itemId}/rescrape/snapshots/${snapshotId}`)
      if (!res.ok) throw await apiError(res)
      const payload = await res.json()
      setData(payload)
      setLiveLogs(payload.logs || [])
      setViewingSnapshot(
        (snapshots || []).find((entry) => entry.id === snapshotId) || { id: snapshotId }
      )
      setSnapshots(null)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSnapshotLoading(false)
    }
  }
  const backToLatest = () => {
    setViewingSnapshot(null)
    runPreview()
  }
  const apply = async () => {
    if (!itemId || applying) return
    setApplying(true)
    setError('')
    try {
      const url = viewingSnapshot
        ? `/jav/items/${itemId}/rescrape/snapshots/${viewingSnapshot.id}/apply`
        : `/jav/items/${itemId}/rescrape/apply`
      const res = await apiFetch(url, { method: 'POST' })
      if (!res.ok) throw await apiError(res)
      const payload = await res.json()
      onApplied?.(payload?.item)
      onClose?.()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setApplying(false)
    }
  }

  const saveField = async (field) => {
    if (!itemId || savingField) return
    setSavingField(field.key)
    setError('')
    // Sample images may arrive only inside the scrape payload; fall back to it
    // so "save this row" always writes the freshly scraped pictures.
    let value = field.value
    if (field.key === 'sample_images' && !Array.isArray(value)) {
      value = data?.info?.sample_images ?? liveFields?.sample_images?.value ?? null
    }
    try {
      const res = await apiFetch(`/jav/items/${itemId}/rescrape/apply-field`, {
        method: 'POST',
        headers: { ...jsonHeaders },
        body: JSON.stringify({ key: field.key, value, source: field.source }),
      })
      if (!res.ok) throw await apiError(res)
      const payload = await res.json()
      onApplied?.(payload?.item)
      // The image rows compare against the stored bytes; once the download
      // finished they match, otherwise the row keeps saying "changed" until the
      // next full scrape.
      if (field.key === 'cover' || field.key === 'sample_images') {
        setData((prev) =>
          prev
            ? {
                ...prev,
                cover_same: field.key === 'cover' ? true : prev.cover_same,
                samples_same: field.key === 'sample_images' ? true : prev.samples_same,
                cover_exists: field.key === 'cover' ? true : prev.cover_exists,
              }
            : prev
        )
      }
      setSavedField(field.key)
      setFieldNote(
        field.key === 'sample_images' && Array.isArray(value)
          ? zh(`已写入 ${value.length} 张剧照`, `Saved ${value.length} screenshots`)
          : field.key === 'tags' && Array.isArray(field.value)
          ? zh(`已写入 ${field.value.length} 个标签`, `Saved ${field.value.length} tags`)
          : field.key === 'actors' && Array.isArray(field.value)
            ? zh(`已写入 ${field.value.length} 位演员`, `Saved ${field.value.length} actors`)
            : zh('已写入', 'Saved')
      )
      setTimeout(() => setFieldNote(''), 4000)
      setTimeout(() => {
        setSavedField((prev) => (prev === field.key ? null : prev))
      }, 2000)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSavingField(null)
    }
  }

  const currentValues = useMemo(() => {
    if (!item) return {}
    const idols = Array.isArray(item.idols) ? item.idols : []
    return {
      title: item.title || '',
      zh_title: item.zh_title || '',
      description: item.description || '',
      studio: item.studio?.name || '',
      series: item.series?.name || '',
      release_unix: item.release_unix || 0,
      duration_min: item.duration_min || 0,
      is_uncensored: item.is_uncensored,
      actors: nameList(idols.filter((entry) => entry?.gender !== 'male')),
      male_actors: nameList(idols.filter((entry) => entry?.gender === 'male')),
      tags: nameList(item.tags),
      // Scraped tags only: hand-added tags stay out of the comparison, otherwise
      // a work with one manual tag reads "changed" forever. The server knows
      // which ones those are, so prefer its list when the run supplies it.
      scraped_tags: Array.isArray(data?.stored_tags)
        ? nameList(data.stored_tags)
        : nameList((Array.isArray(item.tags) ? item.tags : []).filter((tag) => !tag?.is_user)),
      sample_images: sampleList(item.sample_images),
    }
  }, [item, data?.stored_tags])

  const fieldStatus = (field) => {
    if (!field.has_data) return 'empty'
    const current = field.key === 'tags' ? currentValues.scraped_tags : currentValues[field.key]
    const next = field.key === 'sample_images' ? sampleList(field.value) : field.value
    // The server compares the actual image bytes, so an image that is already
    // stored with the same size counts as unchanged even without a URL.
    if (field.key === 'cover' && data?.cover_same) return 'same'
    if (field.key === 'sample_images' && data?.samples_same) return 'same'
    if (isEmptyValue(current)) return field.key === 'cover' && data?.cover_exists ? 'changed' : 'new'
    return sameValue(current, next) ? 'same' : 'changed'
  }

  // Re-walks the sources for this title only and refreshes one row, without
  // writing anything to the library.
  const rescrapeField = async (field) => {
    if (!itemId || scrapingField) return
    setScrapingField(field.key)
    setError('')
    setFieldWarnings((prev) => {
      if (!prev[field.key]) return prev
      const next = { ...prev }
      delete next[field.key]
      return next
    })
    const label0 = FIELD_LABELS[field.key]?.[0] || field.key
    const labelEn0 = FIELD_LABELS[field.key]?.[1] || field.key
    const setWarning = (text) =>
      setFieldWarnings((prev) => ({ ...prev, [field.key]: text }))
    // A hung JavDB request used to leave the row spinning forever, so the call
    // gets its own deadline and reports it in the row.
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 120000)
    try {
      // JavDB is the only source that marks male performers, and its page is the
      // only place the male cast is listed; ask it directly for that row.
      const fieldQuery = field.key === 'male_actors' ? '?source=javdb' : ''
      setLiveMode(true)
      setFieldRun(true)
      // 单字段刮削只更新这一行：先把当前表格固定下来，避免这次请求把
      // 其它字段也刷成新值。
      setData((prev) => prev || { fields: rows, stored_tags: data?.stored_tags || [] })
      // Keep whatever the last full walk logged and append this run below it.
      setLiveLogs((prev) => [
        ...(prev.length > 0 ? prev : data?.logs || []),
        {
          source: '',
          status: 'note',
          message: zh(
            `—— 只刮削当前项：${label0}（${field.key === 'male_actors' ? 'JavDB' : '默认顺序'}）——`,
            `-- Single field: ${labelEn0} (${field.key === 'male_actors' ? 'JavDB' : 'default order'}) --`
          ),
        },
      ])
      setProgress({ done: 0, total: 0 })
      setActiveSource('')
      const res = await apiFetch(`/jav/items/${itemId}/rescrape/stream${fieldQuery}`, {
        method: 'POST',
        signal: controller.signal,
      })
      if (!res.ok) throw await apiError(res)
      if (!res.body) throw new Error('streaming is not supported in this browser')
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let payload = null
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let split = buffer.indexOf('\n')
        while (split >= 0) {
          const line = buffer.slice(0, split).trim()
          buffer = buffer.slice(split + 1)
          split = buffer.indexOf('\n')
          if (!line) continue
          let event
          try {
            event = JSON.parse(line)
          } catch {
            continue
          }
          if (event.type === 'start') {
            setActiveSource(event.source)
            setProgress({ done: Math.max(event.index - 1, 0), total: event.total || 0 })
          } else if (event.type === 'result') {
            setLiveLogs((prev) => [...prev, event])
            setProgress({ done: event.index || 0, total: event.total || 0 })
            setActiveSource('')
          } else if (event.type === 'progress') {
            setLiveLogs((prev) => [
              ...prev,
              { source: '', status: 'note', message: event.message || '' },
            ])
          } else if (event.type === 'done') {
            payload = event.payload
            break
          } else if (event.type === 'error') {
            throw new Error(event.message || 'scrape failed')
          }
        }
        if (payload) break
      }
      const next = Array.isArray(payload?.fields)
        ? payload.fields.find((entry) => entry.key === field.key)
        : null
      const label = FIELD_LABELS[field.key]?.[0] || field.key
      const labelEn = FIELD_LABELS[field.key]?.[1] || field.key
      if (next) {
        setData((prev) =>
          prev
            ? {
                ...prev,
                fields: (prev.fields || []).map((entry) => (entry.key === field.key ? next : entry)),
              }
            : prev
        )
        if (next.has_data) {
          setFieldNote(
            zh(`${label}：${previewFieldValue(next.value)}`, `${labelEn}: ${previewFieldValue(next.value)}`)
          )
          setLiveLogs((prev) => [
            ...prev,
            {
              source: next.source || '',
              status: 'note',
              message: zh(
                `完成：${label} 取到 ${previewFieldValue(next.value)}`,
                `Done: ${labelEn} = ${previewFieldValue(next.value)}`
              ),
            },
          ])
        } else {
          setWarning(noDataWarning(field.key))
          setLiveLogs((prev) => [
            ...prev,
            { source: '', status: 'note', message: noDataWarning(field.key) },
          ])
        }
        setTimeout(() => setFieldNote(''), 6000)
      } else {
        setWarning(noDataWarning(field.key))
        setLiveLogs((prev) => [
          ...prev,
          { source: '', status: 'note', message: noDataWarning(field.key) },
        ])
      }
    } catch (err) {
      const message =
        err?.name === 'AbortError'
          ? zh('查询超时：2 分钟没有返回结果，请稍后再试', 'Timed out: no result after 2 minutes, try again later')
          : getErrorMessage(err)
      setError(message)
      setWarning(
        zh(`${label0}没有取到：${message}`, `No ${labelEn0}: ${message}`)
      )
    } finally {
      clearTimeout(timer)
      setScrapingField(null)
    }
  }

  // Before the walk finishes there is no payload yet, so the table is built from
  // whatever the sources have already reported.
  const rows = useMemo(() => {
    if (Array.isArray(data?.fields) && data.fields.length > 0) {
      // 后端只回它这次拿到的字段；缺的（比如入库时没刮到男优）补齐成空行，
      // 这样每一行都能单独「只刮削当前项」。
      const byKey = new Map(data.fields.map((field) => [field.key, field]))
      return FIELD_ORDER.map(
        (key) => byKey.get(key) || { key, source: '', value: null, has_data: false }
      )
    }
    return FIELD_ORDER.map((key) => {
      const hit = liveFields[key]
      return {
        key,
        source: hit?.source || '',
        value: hit ? hit.value : null,
        has_data: hit ? hasValue(hit.value) : false,
      }
    })
  }, [data, liveFields])

  // The walk itself does not need the file, but the log reads better with it.
  const videoPathLabel = (() => {
    const videos = Array.isArray(item?.videos) ? item.videos : []
    const first = videos.find((video) => video?.path || video?.file_path)
    if (!first) return '—'
    // Library paths come through the /host bind mount; that prefix is noise.
    const stripHost = (value) => String(value || '').replace(/^\/host(?=\/|$)/, '')
    const dir = stripHost(first.directory?.path)
    const rel = first.path || first.file_path || ''
    let full = rel
    if (dir) {
      full = rel && !rel.startsWith('/') ? `${dir.replace(/\/+$/, '')}/${rel}` : rel || dir
    }
    full = stripHost(full)
    return videos.length > 1
      ? `${full} ${zh(`（共 ${videos.length} 个文件）`, `(${videos.length} files)`)}`
      : full
  })()
  const logs = liveMode ? liveLogs : data?.logs?.length ? data.logs : liveLogs
  const percent = progress.total
    ? Math.max(4, Math.round((progress.done / progress.total) * 100))
    : 4

  if (!open) return null

  return (
    <AppModal
      ariaLabel={zh('重新刮削', 'Rescrape')}
      className="px-4"
      contentClassName="flex max-h-[92vh] w-full max-w-6xl flex-col rounded-lg bg-white p-4 shadow-xl dark:bg-ui-surface"
      onClose={onClose}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold">{zh('重新刮削', 'Rescrape')}</h2>
          <div className="mt-1 truncate text-xs text-zinc-500 dark:text-ui-faint">
            {data?.code || item?.code || ''}
            {data?.info?.title ? ` · ${data.info.title}` : item?.title ? ` · ${item.title}` : ''}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={openSnapshots}
            disabled={loading || applying || snapshotLoading}
            className="rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs text-zinc-600 transition hover:bg-zinc-50 disabled:opacity-50 dark:border-ui-border dark:text-ui-faint dark:hover:bg-ui-hover"
          >
            {zh('刮削记录', 'History')}
          </button>
          <button
            type="button"
            onClick={(event) => setRescrapeMenuAnchor(event.currentTarget)}
            disabled={loading || applying}
            className="rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs text-zinc-600 transition hover:bg-zinc-50 disabled:opacity-50 dark:border-ui-border dark:text-ui-faint dark:hover:bg-ui-hover"
          >
            {loading ? zh('刮削中…', 'Scraping...') : zh('重新刮削 ▾', 'Rescrape again ▾')}
          </button>
          <Menu
            anchorEl={rescrapeMenuAnchor}
            open={Boolean(rescrapeMenuAnchor)}
            onClose={() => setRescrapeMenuAnchor(null)}
            disableScrollLock
          >
            <MenuItem onClick={() => handleRescrape('')}>
              {zh('默认顺序刮削（按数据源设置）', 'Default order (data source priority)')}
            </MenuItem>
            <MenuItem onClick={() => handleRescrape('javdb')}>
              {zh('仅 JavDB 刮削', 'JavDB only')}
            </MenuItem>
          </Menu>
          <button
            type="button"
            onClick={apply}
            disabled={loading || applying || !data}
            className="rounded-lg bg-ui-primary px-3 py-1.5 text-xs font-medium text-white transition hover:bg-ui-primary-hover disabled:opacity-50"
          >
            {applying ? zh('写入中…', 'Saving...') : zh('写入库', 'Save to library')}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-2 py-1 text-zinc-500 hover:bg-zinc-100 dark:text-ui-faint dark:hover:bg-ui-hover"
            aria-label={zh('关闭', 'Close')}
          >
            ✕
          </button>
        </div>
      </div>

      {error && <p className="mb-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
      {fieldNote ? (
        <p className="mb-2 rounded bg-emerald-50 px-2.5 py-1 text-[12px] text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
          {fieldNote}
        </p>
      ) : null}

      {viewingSnapshot ? (
        <div className="mb-2 flex items-center justify-between gap-3 rounded-lg bg-amber-50 px-3 py-1.5 text-[11px] text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
          <span>
            {zh('正在查看历史记录：', 'Viewing saved run: ')}
            {viewingSnapshot.created_at
              ? new Date(viewingSnapshot.created_at).toLocaleString()
              : ''}
          </span>
          <button type="button" onClick={backToLatest} className="underline">
            {zh('返回最新刮削', 'Back to latest')}
          </button>
        </div>
      ) : null}
      <div className="mb-3">
        <div className="flex items-center justify-between gap-3 text-[11px] text-zinc-500 dark:text-ui-faint">
          <span>
            {loading
              ? activeSource
                ? zh(`正在查询 ${activeSource}`, `Querying ${activeSource}`)
                : zh('刮削中…', 'Scraping...')
              : scrapingField
                ? zh(`正在单项刮削：${FIELD_LABELS[scrapingField]?.[0] || scrapingField}`, `Single field: ${FIELD_LABELS[scrapingField]?.[1] || scrapingField}`)
                : fieldRun
                  ? zh('单项刮削已结束', 'Single field finished')
                  : data
                    ? zh('整轮刮削已完成', 'Full walk finished')
                    : zh('未开始', 'Not started')}
          </span>
          <span>{progress.total > 0 ? `${progress.done} / ${progress.total}` : ''}</span>
        </div>
        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded bg-zinc-100 dark:bg-ui-border">
          <div
            className={`h-full transition-all ${loading ? 'bg-ui-primary' : 'bg-emerald-500'}`}
            style={{ width: `${data ? 100 : percent}%` }}
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        {snapshots !== null ? (
          <div className="mb-4">
            <div className="mb-2 flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-zinc-800 dark:text-ui-text">
                {zh('刮削记录', 'Scrape history')}
              </h3>
              <button
                type="button"
                onClick={() => setSnapshots(null)}
                className="rounded px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-100 dark:text-ui-faint dark:hover:bg-ui-hover"
              >
                {zh('返回', 'Back')}
              </button>
            </div>
            {snapshotLoading ? (
              <p className="py-3 text-[12px] text-zinc-500 dark:text-ui-faint">
                {zh('加载中…', 'Loading...')}
              </p>
            ) : null}
            {!snapshotLoading && snapshots.length === 0 ? (
              <p className="py-3 text-[12px] text-zinc-400 dark:text-ui-faint">
                {zh('还没有刮削记录', 'No runs yet')}
              </p>
            ) : null}
            <ul className="divide-y divide-zinc-100 dark:divide-ui-border">
              {snapshots.map((entry) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    onClick={() => loadSnapshot(entry.id)}
                    className="flex w-full items-center justify-between gap-3 py-2 text-left transition hover:bg-zinc-50 dark:hover:bg-ui-hover"
                  >
                    <span className="text-[12px] text-zinc-700 dark:text-ui-text">
                      {new Date(entry.created_at).toLocaleString()}
                    </span>
                    <span className="text-[11px] text-zinc-400 dark:text-ui-faint">
                      {entry.code}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <div className={`grid gap-6 md:grid-cols-2 ${snapshots !== null ? 'hidden' : ''}`}>
          <section>
            <h3 className="text-sm font-semibold text-zinc-800 dark:text-ui-text">
              {zh('详细数据', 'Details')}
            </h3>
            <dl className="mt-3 divide-y divide-zinc-100 text-[12px] dark:divide-ui-border">
              {rows.map((field) => {
                const labels = FIELD_LABELS[field.key] || [field.key, field.key]
                const canSave =
                  Boolean(data) &&
                  SINGLE_WRITABLE.has(field.key) &&
                  (field.has_data ||
                    (field.key === 'sample_images' &&
                      (Array.isArray(data?.info?.sample_images) && data.info.sample_images.length > 0)))
                const status = fieldStatus(field)
                const rowTone =
                  status === 'new'
                    ? 'rounded-md bg-amber-50/80 ring-1 ring-amber-100 dark:bg-amber-950/30 dark:ring-amber-900'
                    : status === 'changed'
                      ? 'rounded-md bg-sky-50/80 ring-1 ring-sky-100 dark:bg-sky-950/30 dark:ring-sky-900'
                      : ''
                return (
                  <div key={field.key} className={`flex items-start gap-3 px-1.5 py-2 ${rowTone}`}>
                    <dt className="flex w-[5.5rem] shrink-0 flex-wrap items-center gap-1 pt-0.5 text-zinc-500 dark:text-ui-faint">
                      {zh(labels[0], labels[1])}
                      {status === 'new' ? (
                        <span className="rounded bg-amber-100 px-1 text-[10px] font-medium text-amber-700 dark:bg-amber-900 dark:text-amber-200">
                          {zh('新增', 'New')}
                        </span>
                      ) : status === 'changed' ? (
                        <span className="rounded bg-sky-100 px-1 text-[10px] font-medium text-sky-700 dark:bg-sky-900 dark:text-sky-200">
                          {zh('变化', 'Changed')}
                        </span>
                      ) : null}
                    </dt>
                    <dd className="min-w-0 flex-1 text-zinc-800 dark:text-ui-text">
                      {renderValue(field)}
                      {fieldWarnings[field.key] ? (
                        <p className="mt-1 rounded bg-red-50 px-1.5 py-1 text-[11px] leading-4 text-red-600 dark:bg-red-950/40 dark:text-red-300">
                          {fieldWarnings[field.key]}
                        </p>
                      ) : null}
                      {status === 'changed' ? (
                        <p className="mt-0.5 truncate text-[11px] text-zinc-400 dark:text-ui-faint">
                          {zh('原：', 'was: ')}
                          {formatStoredValue(field.key, currentValues[field.key])}
                        </p>
                      ) : null}
                    </dd>
                    {field.source ? (
                      field.source_url ? (
                        <a
                          href={field.source_url}
                          target="_blank"
                          rel="noreferrer noopener"
                          title={zh('在来源站打开', 'Open on the source site')}
                          className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[11px] font-medium leading-none transition hover:underline ${sourceTone(field.source)}`}
                        >
                          {displaySource(field.source)}
                        </a>
                      ) : (
                        <span
                          className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[11px] font-medium leading-none ${sourceTone(field.source)}`}
                        >
                          {displaySource(field.source)}
                        </span>
                      )
                    ) : null}
                    <IconButton
                      size="small"
                      onClick={() => void rescrapeField(field)}
                      disabled={scrapingField === field.key || loading}
                      title={zh('只刮削当前项', 'Rescrape this field only')}
                      aria-label={zh('只刮削当前项', 'Rescrape this field only')}
                      sx={{ width: 24, height: 24, padding: '2px', fontSize: 16 }}
                    >
                      {scrapingField === field.key ? (
                        <CircularProgress size={12} />
                      ) : (
                        <RefreshRoundedIcon fontSize="inherit" />
                      )}
                    </IconButton>
                    <IconButton
                      size="small"
                      onClick={() => saveField(field)}
                      disabled={!canSave || savingField === field.key}
                      title={
                        canSave
                          ? zh('只写入这一项', 'Save this field only')
                          : zh('刮削完成后可单独写入', 'Available after the scrape finishes')
                      }
                      aria-label={zh('只写入这一项', 'Save this field only')}
                      sx={{ width: 24, height: 24, padding: '2px', fontSize: 16 }}
                    >
                      {savedField === field.key ? (
                        <CheckRoundedIcon fontSize="inherit" sx={{ color: '#059669' }} />
                      ) : savingField === field.key ? (
                        <CircularProgress size={12} />
                      ) : (
                        <SaveRoundedIcon fontSize="inherit" />
                      )}
                    </IconButton>
                  </div>
                )
              })}
            </dl>
          </section>

          <section>
            <h3 className="text-sm font-semibold text-zinc-800 dark:text-ui-text">
              {zh('刮削日志', 'Scrape log')}
            </h3>
            <ol className="mt-4 overflow-hidden">
              <li className="relative pb-8">
                <div
                  aria-hidden="true"
                  className="absolute left-3 top-3 -ml-px h-full w-0.5 bg-zinc-200 dark:bg-ui-border"
                />
                <div className="relative flex items-start">
                  <span className="flex h-9 items-center">
                    <span className="relative z-10 flex h-6 w-6 items-center justify-center rounded-full bg-zinc-600 dark:bg-zinc-500">
                      <CheckRoundedIcon sx={{ fontSize: 14, color: '#fff' }} />
                    </span>
                  </span>
                  <span className="ml-4 flex min-w-0 flex-col">
                    <span className="text-sm font-medium text-zinc-900 dark:text-ui-text">
                      {zh('解析番号', 'Parsing code')}
                    </span>
                    <span className="flex flex-nowrap items-start gap-x-1.5 text-[13px] leading-6 text-zinc-500 dark:text-ui-faint">
                      <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-lime-500/80" />
                      <span className="break-all">
                        {zh('视频文件路径', 'File')}: {videoPathLabel}
                      </span>
                    </span>
                    <span className="flex flex-nowrap items-start gap-x-1.5 text-[13px] leading-6 text-zinc-500 dark:text-ui-faint">
                      <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-lime-500/80" />
                      <span className="break-all">
                        {zh('番号识别结果', 'Code')}: {data?.code || item?.code || '—'}
                      </span>
                    </span>
                  </span>
                </div>
              </li>
              <li className="relative">
                <div
                  aria-hidden="true"
                  className="absolute left-3 top-3 -ml-px h-[calc(100%-1.5rem)] w-0.5 bg-zinc-200 dark:bg-ui-border"
                />
                <div className="relative flex items-start">
                  <span className="flex h-9 items-center">
                    <span className="relative z-10 flex h-6 w-6 items-center justify-center rounded-full bg-zinc-600 dark:bg-zinc-500">
                      <CheckRoundedIcon sx={{ fontSize: 14, color: '#fff' }} />
                    </span>
                  </span>
                  <span className="ml-4 flex min-w-0 flex-col">
                    <span className="text-sm font-medium text-zinc-900 dark:text-ui-text">
                      {zh('刮削数据', 'Scraping')}
                    </span>
                    {logs.map((log, index) => {
                      const tone = log.status === 'ok' ? 'bg-lime-500/80' : 'bg-amber-500/80'
                      const seconds = ((log.elapsed_ms || 0) / 1000).toFixed(3)
                      if (log.status === 'note') {
                        return (
                          <span
                            key={`note-${index}`}
                            className="flex flex-nowrap items-start gap-x-1.5 text-[13px] leading-6 text-zinc-500 dark:text-ui-faint"
                          >
                            <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500/80" />
                            <span className="break-all">{log.message}</span>
                          </span>
                        )
                      }
                      const text =
                        log.status === 'ok'
                          ? zh(
                              `成功抓取到数据，用时 ${seconds}s <${log.source}>`,
                              `Scraped in ${seconds}s <${log.source}>`
                            )
                          : log.status === 'not_found'
                            ? zh(
                                `未抓取到数据 <${log.source}>：未找到详情页`,
                                `No data from <${log.source}>: page not found`
                              )
                            : zh(
                                `未抓取到数据 <${log.source}>：${log.message || '请求失败'}`,
                                `No data from <${log.source}>: ${log.message || 'request failed'}`
                              )
                      const filled = (log.added || [])
                        .map((key) => {
                          const labels = FIELD_LABELS[key] || [key, key]
                          return zh(labels[0], labels[1])
                        })
                        .join('、')
                      return (
                        <span
                          key={`${log.source}-${index}`}
                          className="flex flex-nowrap items-start gap-x-1.5 text-[13px] leading-6 text-zinc-500 dark:text-ui-faint"
                          title={filled ? `${zh('补齐：', 'Filled: ')}${filled}` : undefined}
                        >
                          <span className={`mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full ${tone}`} />
                          <span className="break-all">{text}</span>
                        </span>
                      )
                    })}
                    {logs.length === 0 ? (
                      <span className="flex flex-nowrap items-start gap-x-1.5 text-[13px] leading-6 text-zinc-400 dark:text-ui-faint">
                        <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-400" />
                        <span>{zh('等待第一个站点返回…', 'Waiting for the first source...')}</span>
                      </span>
                    ) : null}
                    {data && !fieldRun ? (
                      <span className="flex flex-nowrap items-start gap-x-1.5 text-[13px] leading-6 text-zinc-600 dark:text-ui-secondary">
                        <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-lime-500/80" />
                        <span className="font-medium">
                          {zh(
                            '整轮刮削完成：上面每一行就是这一次各数据源的结果',
                            'Full walk finished: each line above is one source from this run'
                          )}
                        </span>
                      </span>
                    ) : null}
                  </span>
                </div>
              </li>
            </ol>
          </section>
        </div>
      </div>
    </AppModal>
  )
}
