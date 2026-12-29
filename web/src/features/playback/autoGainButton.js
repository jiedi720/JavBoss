import { zh } from '@/utils/i18n'

export const AUTO_GAIN_STORAGE_KEY = 'javboss.player.autoGain'
export const AUTO_GAIN_CHANGE_EVENT = 'javboss:auto-gain-change'

const TARGET_RMS = 0.08 // ≈ -22 dBFS
const MAX_GAIN = 4 // up to +12 dB for very quiet videos
const SILENCE_RMS = 0.003

export function readAutoGainEnabled() {
  try {
    const raw = localStorage.getItem(AUTO_GAIN_STORAGE_KEY)
    return raw == null ? true : raw === '1'
  } catch {
    return true
  }
}

export function setAutoGainEnabled(enabled) {
  try {
    localStorage.setItem(AUTO_GAIN_STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new CustomEvent(AUTO_GAIN_CHANGE_EVENT, { detail: { enabled } }))
}

export function registerAutoGainButton(videojs) {
  const Button = videojs.getComponent('Button')

  class AutoGainButton extends Button {
    constructor(player, options) {
      super(player, options)
      this.label = document.createElement('span')
      this.label.className = 'vjs-auto-gain-value'
      this.el().appendChild(this.label)
      this.handleGainChange = this.handleGainChange.bind(this)
      window.addEventListener(AUTO_GAIN_CHANGE_EVENT, this.handleGainChange)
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
      setAutoGainEnabled(!readAutoGainEnabled())
    }

    handleGainChange() {
      const enabled = readAutoGainEnabled()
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
// RMS of the audio track. Only boosts (gain >= 1) so loud videos are untouched,
// and a compressor after the gain node keeps peaks from clipping.
export function attachAutoVolumeGain(player) {
  const video = player?.el?.()?.querySelector('video')
  const AudioContextClass = window.AudioContext || window.webkitAudioContext
  if (!video || !AudioContextClass) return () => {}

  let graph = null
  let timer = null
  let enabled = readAutoGainEnabled()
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
    graph = { ctx, source, analyser, gain, compressor, samples: new Float32Array(analyser.fftSize) }
    return graph
  }

  const measure = () => {
    if (!graph || !enabled || disposed) return
    const { ctx, analyser, gain, samples } = graph
    if (ctx.state !== 'running') return
    analyser.getFloatTimeDomainData(samples)
    let sum = 0
    for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i]
    const rms = Math.sqrt(sum / samples.length)
    if (rms < SILENCE_RMS) return
    const target = Math.min(MAX_GAIN, Math.max(1, TARGET_RMS / rms))
    gain.gain.setTargetAtTime(target, ctx.currentTime, 0.35)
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
        graph.gain.gain.setTargetAtTime(1, graph.ctx.currentTime, 0.05)
      }
      return
    }
    if (graph && graph.ctx.state === 'running') {
      stopTimer()
      timer = setInterval(measure, 180)
      measure()
    }
  }

  const handlePlay = () => {
    if (disposed || !enabled) return
    try {
      const g = ensureGraph()
      if (g.ctx.state === 'suspended') void g.ctx.resume().then(sync).catch(() => {})
      sync()
    } catch {
      // WebAudio unavailable for this source; keep native playback
    }
  }

  const handleChange = (event) => {
    enabled = Boolean(event?.detail?.enabled)
    if (enabled) handlePlay()
    sync()
  }

  const handleDispose = () => {
    disposed = true
    stopTimer()
    window.removeEventListener(AUTO_GAIN_CHANGE_EVENT, handleChange)
    if (graph) {
      try {
        graph.source.disconnect()
        graph.analyser.disconnect()
        graph.gain.disconnect()
        graph.compressor.disconnect()
        void graph.ctx.close()
      } catch {
        // ignore cleanup errors
      }
      graph = null
    }
  }

  window.addEventListener(AUTO_GAIN_CHANGE_EVENT, handleChange)
  player.on('play', handlePlay)
  player.on('dispose', handleDispose)
  if (!player.paused()) handlePlay()

  return handleDispose
}
