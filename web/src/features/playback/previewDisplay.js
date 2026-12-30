import { fetchVideoPreview } from '@/features/playback/api'
import { zh } from '@/utils/i18n'

const HOVER_DELAY = 180
const RETRY_DELAY = 2000
const MAX_IMAGES = 48

function chapterTitleAt(player, time) {
  const chapters = player?.javbossChapters
  if (!Array.isArray(chapters) || chapters.length === 0) return ''
  const seconds = Number(time)
  if (!Number.isFinite(seconds)) return ''
  let current = null
  for (const chapter of chapters) {
    const start = Number(chapter.start) || 0
    const end = chapter.end == null ? null : Number(chapter.end)
    if (seconds + 0.001 < start) break
    if (seconds >= start && (end == null || seconds < end + 0.001)) {
      current = chapter
      break
    }
  }
  return String(current?.title || '').trim()
}

export function registerPreviewDisplay(videojs) {
  const ProgressControl = videojs.getComponent('ProgressControl')
  const MouseTimeDisplay = videojs.getComponent('MouseTimeDisplay')
  const TimeTooltip = videojs.getComponent('TimeTooltip')

  // All three native hover components use leading-only throttles, so the last
  // pointer position can be lost even after the mouse stops. Remove those
  // wrappers; TimeTooltip.updateTime already coalesces the latest position into
  // one animation frame. Keep native seeking, formatting and tooltip placement.
  class PreviewProgressControl extends ProgressControl {
    constructor(player, options) {
      super(player, options)
      this.off(this.el(), ['mousemove', 'touchmove'], this.handleMouseMove)
      this.handleMouseMove = ProgressControl.prototype.handleMouseMove.bind(this)
      this.on(this.el(), ['mousemove', 'touchmove'], this.handleMouseMove)
    }
  }

  class PreviewTimeTooltip extends TimeTooltip {
    constructor(player, options) {
      super(player, options)
      this.currentTime = 0
      this.update = this.updateWithChapter.bind(this)
    }

    updateTime(seekBarRect, seekBarPoint, time, cb) {
      this.currentTime = Number(time) || 0
      return TimeTooltip.prototype.updateTime.call(this, seekBarRect, seekBarPoint, time, cb)
    }

    updateWithChapter(seekBarRect, seekBarPoint, content) {
      const title = chapterTitleAt(this.player(), this.currentTime)
      const text = title ? `${content}\n${title}` : content
      return TimeTooltip.prototype.update.call(this, seekBarRect, seekBarPoint, text)
    }
  }

  class PreviewDisplay extends MouseTimeDisplay {
    constructor(player, options) {
      super(player, options)
      this.update = PreviewDisplay.prototype.update.bind(this)
      this.images = new Map()
      this.source = null
      this.hoverBucket = null
      this.timer = null
      this.retryTimer = null
      this.retryAfter = 0
      this.request = null
      this.hasImage = false
      this.image = document.createElement('img')
      this.image.className = 'player-timeline-preview'
      this.image.alt = ''
      this.image.hidden = true
      this.el().appendChild(this.image)
      this.placeholder = document.createElement('div')
      this.placeholder.className = 'player-timeline-preview-loading'
      this.placeholder.textContent = zh('预览生成中…', 'Loading preview...')
      this.placeholder.hidden = true
      this.el().appendChild(this.placeholder)
      this.image.onload = () => {
        if (!this.source || this.hoverBucket === null) return
        this.image.hidden = false
        this.placeholder.hidden = true
        this.hasImage = true
      }
      this.image.onerror = () => {
        this.image.hidden = true
        this.placeholder.hidden = true
        this.hasImage = false
      }
      player.ready(() => {
        if (this.isDisposed()) return
        this.progress = player.getChild('controlBar').getChild('progressControl').el()
        this.on(this.progress, 'mouseleave', () => this.cancel())
      })
      this.on(player, ['userinactive', 'loadstart'], () => this.cancel())
    }

    setSource(source) {
      this.clearTimers()
      this.request?.abort()
      this.request = null
      this.hoverBucket = null
      this.hasImage = false
      this.image.hidden = true
      this.placeholder.hidden = true
      this.image.removeAttribute('src')
      for (const url of this.images.values()) URL.revokeObjectURL(url)
      this.images.clear()
      this.source = source
      this.retryAfter = 0
    }

    clearTimers() {
      this.clearTimeout(this.timer)
      this.timer = null
      this.clearTimeout(this.retryTimer)
      this.retryTimer = null
    }

    // Pointer left the timeline or controls went inactive. Do not abort an
    // in-flight request: let it finish so its result is cached, and never show
    // it after the pointer has gone.
    cancel() {
      this.clearTimers()
      this.hoverBucket = null
      this.image.hidden = true
      this.placeholder.hidden = true
      this.hasImage = false
    }

    showImage(url) {
      this.placeholder.hidden = true
      this.image.hidden = false
      this.hasImage = true
      if (this.image.src !== url) this.image.src = url
    }

    scheduleFetch(delay = HOVER_DELAY) {
      if (this.timer || this.retryTimer || this.request) return
      this.timer = this.setTimeout(() => {
        this.timer = null
        this.fetchPending()
      }, delay)
    }

    scheduleRetry() {
      if (this.retryTimer || this.hoverBucket === null) return
      this.retryTimer = this.setTimeout(() => {
        this.retryTimer = null
        this.retryAfter = 0
        if (!this.source || this.hoverBucket === null || !this.progress?.matches(':hover')) return
        if (!this.hasImage) this.placeholder.hidden = false
        this.fetchPending()
      }, RETRY_DELAY)
    }

    update(rect, point) {
      super.update(rect, point)
      const duration = this.player().duration()
      // Only request previews while the pointer is over the progress control.
      if (
        !this.source ||
        !this.progress?.matches(':hover') ||
        !Number.isFinite(duration) ||
        duration <= 0
      )
        return
      const time = Math.min(Math.max(0, point * duration), Math.max(0, duration - 0.001))
      const bucket = Math.floor(time)
      const width = Math.min(192, rect.width)
      const position = rect.width * point
      const left = `${Math.max(0, Math.min(position - width / 2, rect.width - width)) - position}px`
      this.image.style.width = `${width}px`
      this.image.style.left = left
      // 章节名提示与预览图同宽、同左对齐，放在预览图上方不重叠
      const tooltip = this.el()?.querySelector('.vjs-time-tooltip')
      if (tooltip) {
        tooltip.style.width = `${width}px`
        tooltip.style.left = left
        tooltip.style.transform = 'none'
      }
      if (this.placeholder) {
        this.placeholder.style.width = `${width}px`
        this.placeholder.style.left = left
      }
      if (bucket === this.hoverBucket) return
      this.hoverBucket = bucket
      const cached = this.images.get(bucket)
      if (cached) {
        this.images.delete(bucket)
        this.images.set(bucket, cached)
        this.showImage(cached)
        return
      }
      // Keep the previous preview visible while the next one loads. Only show
      // the loading box when there is no image yet at all. Do not reset the
      // debounce timer on every bucket change: while the pointer sweeps across
      // the bar we still want the pending request to fire for the latest spot.
      if (!this.hasImage) {
        this.image.hidden = true
        this.placeholder.hidden = false
      }
      this.scheduleFetch()
    }

    async fetchPending() {
      if (!this.source || this.hoverBucket === null) return
      const bucket = this.hoverBucket
      const cached = this.images.get(bucket)
      if (cached) {
        this.showImage(cached)
        return
      }
      // One request at a time: the gateway does not cancel upstream work when
      // the browser moves the pointer, so firing previews for every bucket
      // fills the server's 2 preview workers with 503s.
      if (this.request) return
      if (Date.now() < this.retryAfter) {
        if (!this.hasImage) this.placeholder.hidden = true
        this.scheduleRetry()
        return
      }
      const source = this.source
      const request = new AbortController()
      this.request = request
      try {
        const blob = await fetchVideoPreview(source.id, source.locationId, bucket, request.signal)
        if (this.source !== source) return
        const url = URL.createObjectURL(blob)
        this.images.set(bucket, url)
        if (this.images.size > MAX_IMAGES) {
          const oldest = this.images.keys().next().value
          URL.revokeObjectURL(this.images.get(oldest))
          this.images.delete(oldest)
        }
        this.retryAfter = 0
        // 鼠标还在进度条上就立刻显示刚取到的预览；即使指针已经滑到附近别的秒，
        // 也先给真实画面再继续追最新位置，避免一直停在「预览生成中…」。
        if (this.hoverBucket !== null) {
          this.showImage(url)
        }
      } catch {
        if (this.source === source && !request.signal.aborted) {
          this.retryAfter = Date.now() + RETRY_DELAY
          if (!this.hasImage) this.placeholder.hidden = true
          this.scheduleRetry()
        }
      } finally {
        if (this.request === request) this.request = null
        if (this.source === source && this.hoverBucket !== null && !this.request) {
          const cachedNow = this.images.get(this.hoverBucket)
          if (cachedNow) {
            this.showImage(cachedNow)
          } else if (!this.timer && !this.retryTimer) {
            if (Date.now() < this.retryAfter) this.scheduleRetry()
            else this.scheduleFetch(0)
          }
        }
      }
    }

    dispose() {
      this.clearTimers()
      this.request?.abort()
      this.request = null
      for (const url of this.images.values()) URL.revokeObjectURL(url)
      this.images.clear()
      this.source = null
      this.image.onload = null
      this.image.onerror = null
      this.placeholder = null
      super.dispose()
    }
  }

  videojs.registerComponent('JavBossPreviewProgressControl', PreviewProgressControl)
  videojs.registerComponent('JavBossPreviewTimeTooltip', PreviewTimeTooltip)
  videojs.registerComponent('JavBossPreviewDisplay', PreviewDisplay)
}
