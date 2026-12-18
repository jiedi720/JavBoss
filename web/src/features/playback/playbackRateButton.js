import { zh } from '@/utils/i18n'

export const PLAYBACK_RATE_STEPS = [1, 1.2, 1.5]
const WHEEL_THRESHOLD = 100

function formatPlaybackRate(rate) {
  const value = Number(rate)
  if (!Number.isFinite(value)) return '1x'
  return `${Number(value.toFixed(2)).toString()}x`
}

function wheelDelta(event) {
  if (event.deltaMode === 1) return event.deltaY * (WHEEL_THRESHOLD / 3)
  if (event.deltaMode === 2) return event.deltaY * WHEEL_THRESHOLD
  return event.deltaY
}

export function registerPlaybackRateButton(videojs) {
  const Button = videojs.getComponent('Button')

  class PlaybackRateButton extends Button {
    constructor(player, options) {
      super(player, options)
      this.rateValue = document.createElement('span')
      this.rateValue.className = 'vjs-playback-rate-value'
      this.el().appendChild(this.rateValue)
      this.wheelAccumulator = 0
      this.updateRateLabel = this.updateRateLabel.bind(this)
      this.handleWheel = this.handleWheel.bind(this)
      this.handleContextMenu = this.handleContextMenu.bind(this)
      this.on(player, ['ratechange', 'loadstart', 'reset'], this.updateRateLabel)
      this.on(this.el(), 'contextmenu', this.handleContextMenu)
      this.el().addEventListener('wheel', this.handleWheel, { passive: false })
      this.controlText(zh('播放速度（滚轮调速，右键 1x）', 'Playback speed (wheel to change, right-click for 1x)'))
      this.updateRateLabel()
    }

    buildCSSClass() {
      return `vjs-playback-rate ${super.buildCSSClass()}`
    }

    rateIndex(rate) {
      return PLAYBACK_RATE_STEPS.findIndex((item) => Math.abs(item - rate) < 0.001)
    }

    setRateByIndex(index) {
      const bounded = Math.min(PLAYBACK_RATE_STEPS.length - 1, Math.max(0, index))
      this.player().playbackRate(PLAYBACK_RATE_STEPS[bounded])
    }

    handleClick(event) {
      event?.preventDefault?.()
      event?.stopPropagation?.()
      const player = this.player()
      if (!player) return
      const current = this.rateIndex(player.playbackRate())
      const next = current < 0 ? 0 : (current + 1) % PLAYBACK_RATE_STEPS.length
      player.playbackRate(PLAYBACK_RATE_STEPS[next])
    }

    handleWheel(event) {
      event.preventDefault()
      event.stopPropagation()
      const delta = wheelDelta(event)
      if (!Number.isFinite(delta) || delta === 0) return
      this.wheelAccumulator += delta
      const steps = Math.trunc(this.wheelAccumulator / WHEEL_THRESHOLD)
      if (steps === 0) return
      this.wheelAccumulator -= steps * WHEEL_THRESHOLD
      const player = this.player()
      if (!player) return
      const current = this.rateIndex(player.playbackRate())
      const base = current < 0 ? 0 : current
      // 滚轮向下（deltaY > 0）加速，向上减速；只在三档内移动，不循环。
      this.setRateByIndex(base + Math.sign(steps))
    }

    handleContextMenu(event) {
      event.preventDefault()
      event.stopPropagation()
      this.player()?.playbackRate(1)
    }

    updateRateLabel() {
      if (!this.rateValue) return
      this.rateValue.textContent = formatPlaybackRate(this.player()?.playbackRate?.() ?? 1)
    }

    dispose() {
      this.el()?.removeEventListener('wheel', this.handleWheel)
      this.el()?.removeEventListener('contextmenu', this.handleContextMenu)
      this.rateValue = null
      super.dispose()
    }
  }

  videojs.registerComponent('JavBossPlaybackRateButton', PlaybackRateButton)
}
