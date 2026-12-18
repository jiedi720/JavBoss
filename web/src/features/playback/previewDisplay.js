import { fetchVideoPreview } from '@/features/playback/api'
import { zh } from '@/utils/i18n'

const HOVER_DELAY = 180
const RETRY_DELAY = 2000
const MAX_IMAGES = 48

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
      this.update = TimeTooltip.prototype.update.bind(this)
    }
  }

  class PreviewDisplay extends MouseTimeDisplay {
    constructor(player, options) {
      super(player, options)
      this.update = PreviewDisplay.prototype.update.bind(this)
      this.images = new Map()
      this.source = null
      this.bucket = null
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
        const visible = Boolean(this.source) && this.images.get(this.bucket) === this.image.src
        this.image.hidden = !visible
        if (visible) this.placeholder.hidden = true
      }
      this.image.onerror = () => {
        this.image.hidden = true
        this.placeholder.hidden = true
      }
      player.ready(() => {
        if (this.isDisposed()) return
        this.progress = player.getChild('controlBar').getChild('progressControl').el()
        this.on(this.progress, 'mouseleave', () => this.cancel())
      })
      this.on(player, ['userinactive', 'loadstart'], () => this.cancel())
    }

    setSource(source) {
      this.cancel()
      for (const url of this.images.values()) URL.revokeObjectURL(url)
      this.images.clear()
      this.source = source
    }

    cancel() {
      this.clearTimeout(this.timer)
      this.timer = null
      this.clearTimeout(this.retryTimer)
      this.retryTimer = null
      this.request?.abort()
      this.request = null
      this.bucket = null
      this.image.hidden = true
      this.image.removeAttribute('src')
      if (this.placeholder) this.placeholder.hidden = true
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
      if (this.placeholder) {
        this.placeholder.style.width = `${width}px`
        this.placeholder.style.left = left
        this.placeholder.hidden = !this.image.hidden
      }
      if (bucket === this.bucket) return
      this.cancel()
      this.bucket = bucket
      const cached = this.images.get(bucket)
      if (cached) {
        this.images.delete(bucket)
        this.images.set(bucket, cached)
        this.placeholder.hidden = true
        this.image.src = cached
        return
      }
      this.placeholder.hidden = false
      this.timer = this.setTimeout(() => this.load(bucket), HOVER_DELAY)
    }

    async load(bucket) {
      if (!this.source) {
        this.bucket = null
        if (this.placeholder) this.placeholder.hidden = true
        return
      }
      const source = this.source
      const request = new AbortController()
      this.request = request
      try {
        const blob = await fetchVideoPreview(source.id, source.locationId, bucket, request.signal)
        if (request.signal.aborted || this.source !== source || this.bucket !== bucket) return
        const url = URL.createObjectURL(blob)
        this.images.set(bucket, url)
        if (this.images.size > MAX_IMAGES) {
          const oldest = this.images.keys().next().value
          URL.revokeObjectURL(this.images.get(oldest))
          this.images.delete(oldest)
        }
        this.image.src = url
      } catch {
        if (!request.signal.aborted && this.source === source) {
          this.bucket = null
          if (this.placeholder) this.placeholder.hidden = true
          // 后端预览进程满（503）时隔一会儿重试，避免占位框永久停在“生成中”。
          this.clearTimeout(this.retryTimer)
          this.retryTimer = this.setTimeout(() => {
            this.retryTimer = null
            if (this.source !== source || this.bucket !== null || !this.progress?.matches(':hover')) return
            this.bucket = bucket
            if (this.placeholder) this.placeholder.hidden = false
            this.load(bucket)
          }, RETRY_DELAY)
        }
      } finally {
        if (this.request === request) this.request = null
        if (this.placeholder && !this.source) this.placeholder.hidden = true
      }
    }

    dispose() {
      this.setSource(null)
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
