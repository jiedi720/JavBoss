import { zh } from '@/utils/i18n'

export const AUTO_GAIN_MAP_KEY = 'javboss.player.autoGainByWork'
export const AUTO_GAIN_CHANGE_EVENT = 'javboss:auto-gain-change'

const TARGET_PEAK = 0.05 // ≈ -26 dBFS, only for genuinely quiet sources
const QUIET_PEAK = 0.025 // sustained peak RMS below this triggers boost
const MAX_GAIN = 3 // up to +9.5 dB
const SILENCE_RMS = 0.003
const WINDOW_MS = 3000 // ignore brief pauses / quiet lines

function readGainMap() {
  try {
    const parsed = JSON.parse(localStorage.getItem(AUTO_GAIN_MAP_KEY) || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

export function autoGainWorkKeyOf(video) {
  const javId = Number(video?.jav_id)
  if (Number.isFinite(javId) && javId > 0) return `jav:${javId}`
  const videoId = Number(video?.id)
  if (Number.isFinite(videoId) && videoId > 0) return `video:${videoId}`
  return ''
}

export function readAutoGainEnabled(workKey) {
  if (!workKey) return false
  return readGainMap()[String(workKey)] === true
}

export function setAutoGainEnabled(workKey, enabled) {
  if (!workKey) return
  const key = String(workKey)
  try {
    const map = readGainMap()
    map[key] = Boolean(enabled)
    localStorage.setItem(AUTO_GAIN_MAP_KEY, JSON.stringify(map))
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(
    new CustomEvent(AUTO_GAIN_CHANGE_EVENT, { detail: { enabled: Boolean(enabled), workKey: key } })
  )
}

export function registerAutoGainButton(videojs) {
  const Button = videojs.getComponent('Button')

  class AutoGainButton extends Button {
    constructor(player, options) {
      super(player, options)
      this.getWorkKey = typeof options?.getWorkKey === 'function' ? options.getWorkKey : () => ''
      this.label = document.createElement('span')
      this.label.className = 'vjs-auto-gain-value'
      this.el().appendChild(this.label)
      this.handleGainChange = this.handleGainChange.bind(this)
      window.addEventListener(AUTO_GAIN_CHANGE_EVENT, this.handleGainChange)
      this.on(player, ['loadstart', 'play'], this.handleGainChange)
      this.on(player, 'dispose', () => {
        window.removeEventListener(AUTO_GAIN_CHANGE_EVENT, this.handleGainChange)
      })
      this.controlText(zh('自动音量增益（放大小声视频）', 'Auto volume gain (boost quiet videos)'))
      this.handleGainChange()
    }

    buildCSSClass() {
      return `vjs-auto-gain-button ${super.buildCSSClass()}`
    }

    handleClick(event) {
      event?.preventDefault?.()
      event?.stopPropagation?.()
      const workKey = this.getWorkKey()
      setAutoGainEnabled(workKey, !readAutoGainEnabled(workKey))
    }

    handleGainChange(event) {
      const workKey = this.getWorkKey()
      if (event?.detail?.workKey && event.detail.workKey !== workKey) return
      const enabled = readAutoGainEnabled(workKey)
      this.el()?.classList.toggle('vjs-auto-gain-on', enabled)
      if (this.label) this.label.textContent = zh('增益', 'AG')
      this.controlText(
        enabled
          ? zh('自动音量增益：开（点击关闭）', 'Auto volume gain: on (click to disable)')
          : zh('自动音量增益：关（点击开启）', 'Auto volume gain: off (click to enable)')
      )
    }
  }

  videojs.registerComponent('JavBossAutoGainButton', AutoGainButton)
}

// Routes the player's <video> through WebAudio and adapts gain to the measured
// RMS of the audio track, remembered per work (default off).
export function attachAutoVolumeGain(player, getWorkKey) {
  const video = player?.el?.()?.querySelector('video')
  const AudioContextClass = window.AudioContext || window.webkitAudioContext
  if (!video || !AudioContextClass) return () => {}

  let graph = null
  let timer = null
  let enabled = readAutoGainEnabled(getWorkKey?.())
  let disposed = false

  const ensureGraph = () => {
    if (graph) return graph
    const ctx = new AudioContextClass()
    const source = ctx.createMediaElementSource(video)
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 1024
    const gain = ctx.createGain()
    gain.gain.value = 1
    const compressor = ctx.createDynamicsCompressor()
    compressor.threshold.value = -10
    compressor.knee.value = 10
    compressor.ratio.value = 10
    compressor.attack.value = 0.003
    compressor.release.value = 0.2
    source.connect(analyser)
    analyser.connect(gain)
    gain.connect(compressor)
    compressor.connect(ctx.destination)
    graph = {
      ctx,
      source,
      analyser,
      gain,
      compressor,
      samples: new Float32Array(analyser.fftSize),
      history: [],
      lastTarget: 1,
    }
    return graph
  }

  const measure = () => {
    if (!graph || !enabled || disposed) return
    const { ctx, analyser, gain, samples, history } = graph
    if (ctx.state !== 'running') return
    analyser.getFloatTimeDomainData(samples)
    let sum = 0
    for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i]
    const rms = Math.sqrt(sum / samples.length)
    if (rms < SILENCE_RMS) return
    const now = performance.now()
    history.push({ t: now, rms })
    while (history.length && now - history[0].t > WINDOW_MS) history.shift()
    if (history.length < 8) return
    // Use the 80th percentile of the last 3s so brief pauses or single loud
    // clicks neither trigger a boost nor mask a genuinely quiet video.
    const values = history.map((entry) => entry.rms).sort((a, b) => a - b)
    const loudness = values[Math.floor(values.length * 0.8)]
    const target =
      loudness < QUIET_PEAK ? Math.min(MAX_GAIN, Math.max(1, TARGET_PEAK / loudness)) : 1
    // Normal-volume videos stay at exactly 1x; releasing gain is fast while
    // boosting ramps slowly to avoid pumping.
    const tau = target < graph.lastTarget ? 0.08 : 0.8
    graph.lastTarget = target
    gain.gain.setTargetAtTime(target, ctx.currentTime, tau)
  }

  const stopTimer = () => {
    if (timer != null) {
      clearInterval(timer)
      timer = null
    }
  }

  const sync = () => {
    if (disposed) return
    if (!enabled) {
      stopTimer()
      if (graph) {
        graph.history.length = 0
        graph.lastTarget = 1
        graph.gain.gain.setTargetAtTime(1, graph.ctx.currentTime, 0.05)
      }
      return
    }
    if (graph && graph.ctx.state === 'running') {
      stopTimer()
      timer = setInterval(measure, 120)
      measure()
    }
  }

  const handlePlay = () => {
    if (disposed) return
    enabled = readAutoGainEnabled(getWorkKey?.())
    if (!enabled) {
      sync()
      return
    }
    try {
      const g = ensureGraph()
      if (g.ctx.state === 'suspended') void g.ctx.resume().then(sync).catch(() => {})
      sync()
    } catch {
      // WebAudio unavailable for this source; keep native playback
    }
  }

  const handleChange = (event) => {
    const workKey = getWorkKey?.()
    if (event?.detail?.workKey && event.detail.workKey !== workKey) return
    enabled = readAutoGainEnabled(workKey)
    if (enabled) handlePlay()
    sync()
  }

  const handleDispose = () => {
    disposed = true
    stopTimer()
    window.removeEventListener(AUTO_GAIN_CHANGE_EVENT, handleChange)
    player.off('loadstart', handlePlay)
    player.off('play', handlePlay)
    if (graph) {
      try {
        const now = graph.ctx.currentTime
        graph.gain.gain.cancelScheduledValues(now)
        graph.gain.gain.setValueAtTime(1, now)
        graph.source.disconnect()
        graph.analyser.disconnect()
        graph.gain.disconnect()
        graph.compressor.disconnect()
        void graph.ctx.close().catch(() => {})
      } catch {
        // ignore cleanup errors
      }
      graph = null
    }
  }

  window.addEventListener(AUTO_GAIN_CHANGE_EVENT, handleChange)
  player.on('loadstart', handlePlay)
  player.on('play', handlePlay)
  player.on('dispose', handleDispose)
  if (!player.paused()) handlePlay()

  return handleDispose
}
