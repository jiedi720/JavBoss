export function normalizePlaybackChapters(raw) {
  if (!Array.isArray(raw)) return []
  const chapters = []
  raw.forEach((chapter, index) => {
    const start = Number(chapter?.start_seconds)
    if (!Number.isFinite(start) || start < 0) return
    let end = Number(chapter?.end_seconds)
    if (!Number.isFinite(end) || end < start) end = null
    chapters.push({
      start,
      end,
      title: String(chapter?.title || '').trim(),
      index,
    })
  })
  chapters.sort((a, b) => a.start - b.start)
  return chapters.map((chapter, index) => {
    if (chapter.end != null) return chapter
    const next = chapters[index + 1]
    return { ...chapter, end: next ? next.start : null }
  })
}

export function chapterLabel(chapter, index) {
  return chapter?.title || `Chapter ${index + 1}`
}

export function formatChapterTime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  }
  return `${minutes}:${String(secs).padStart(2, '0')}`
}

function vttTime(seconds) {
  const ms = Math.max(0, Math.round((Number(seconds) || 0) * 1000))
  const hours = Math.floor(ms / 3600000)
  const minutes = Math.floor((ms % 3600000) / 60000)
  const secs = Math.floor((ms % 60000) / 1000)
  const millis = ms % 1000
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(millis).padStart(3, '0')}`
}

export function buildChaptersVTT(chapters, duration = 0) {
  if (!Array.isArray(chapters) || chapters.length === 0) return ''
  const total = Number(duration) > 0 ? Number(duration) : 0
  const cues = chapters.map((chapter, index) => {
    const start = Math.max(0, Number(chapter.start) || 0)
    let end = Number(chapter.end)
    if (!Number.isFinite(end) || end <= start) {
      end = chapters[index + 1]?.start ?? total
    }
    if (!Number.isFinite(end) || end <= start) end = start + 1
    const baseTitle = chapter.title || `Chapter ${index + 1}`
    const title = `${baseTitle} · ${formatChapterTime(start)}`.replace(/\s+/g, ' ').replace(/-->/g, '→')
    return `${vttTime(start)} --> ${vttTime(end)}\n${title}`
  })
  return `WEBVTT\n\n${cues.join('\n\n')}\n`
}
