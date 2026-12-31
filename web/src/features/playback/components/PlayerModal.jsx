import { useStore } from '@/store'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import QueuePlayNextRoundedIcon from '@mui/icons-material/QueuePlayNextRounded'
import SkipPreviousRoundedIcon from '@mui/icons-material/SkipPreviousRounded'
import SkipNextRoundedIcon from '@mui/icons-material/SkipNextRounded'
import PlaybackPlaylist from '@/features/playback/components/PlaybackPlaylist'
import SubtitleOffsetSettings from '@/features/playback/components/SubtitleOffsetSettings'
import usePlayerPanels from '@/features/playback/hooks/usePlayerPanels'
import usePlaybackScreenshots, {
  currentScreenshot,
  previousScreenshot,
} from '@/features/playback/hooks/usePlaybackScreenshots'
import PlaybackScreenshots, {
  ScreenshotMarkers,
} from '@/features/playback/components/PlaybackScreenshots'
import PhotoLibraryRoundedIcon from '@mui/icons-material/PhotoLibraryRounded'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import CircularProgress from '@mui/material/CircularProgress'
import videojs from 'video.js'
import zhCN from 'video.js/dist/lang/zh-CN.json'
import 'video.js/dist/video-js.css'
import '@/features/playback/components/PlayerModal.css'
import { createVideoScreenshot, fetchPlaybackInfo } from '@/features/video/api'
import { getVideoDisplayName } from '@/utils/display'
import {
  PLAYER_HOTKEY_ACTIONS,
  PLAYER_ACTION_LABELS,
  actionNeedsAmount,
  formatPlayerHotkeyKey,
  normalizePlayerHotkeyKey,
  parsePlayerHotkeys,
} from '@/utils/playerHotkeys'
import { zh } from '@/utils/i18n'
import AppModal from '@/shared/ui/AppModal'
import { getErrorMessage } from '@/utils/errors'
import { selectPlaybackSource, startBrowserPlayback } from '@/utils/browserPlayback'
import { startWatchTracking } from '@/features/playback/watchTime'
import { createBrowserResume } from '@/features/playback/browserResume'
import { startSubtitleLoading } from '@/features/playback/subtitles'
import { registerSubtitleMenu } from '@/features/playback/subtitleMenu'
import { registerTimeDisplay } from '@/features/playback/timeDisplay'
import { registerPreviewDisplay } from '@/features/playback/previewDisplay'
import {
  buildChaptersVTT,
  formatChapterTime,
  normalizePlaybackChapters,
} from '@/features/playback/chapters'
import { formatBookmarkTime, screenshotTimeSeconds } from '@/features/playback/screenshotBookmarks'
import {
  PLAYBACK_RATE_STEPS,
  registerPlaybackRateButton,
} from '@/features/playback/playbackRateButton'
import {
  attachAutoVolumeGain,
  autoGainWorkKeyOf,
  registerAutoGainButton,
} from '@/features/playback/autoGainButton'
import {
  createPlaybackSession,
  reportPlaybackSession,
  resolveVideoSubtitle,
  fetchVideoSubtitleSettings,
} from '@/features/playback/api'
import { fetchTools } from '@/features/settings/api'

registerSubtitleMenu(videojs)
registerTimeDisplay(videojs)
registerPreviewDisplay(videojs)
registerPlaybackRateButton(videojs)
registerAutoGainButton(videojs)

const PLAYER_LANGUAGES = {
  'zh-cn': {
    ...zhCN,
    Chapters: '章节',
  },
}

const VOLUME_STORAGE_KEY = 'javboss.player.volume'
const HOTKEY_HINT_DURATION_MS = 5000
const SUBTITLE_RESULT_DURATION_MS = 3000
const WHEEL_SEEK_SECONDS = 3
const WHEEL_THRESHOLD = 100
const WHEEL_VOLUME_STEP = 0.05
const WHEEL_ZOOM_STEP = 0.1

function formatSignedAmount(amount) {
  return amount > 0 ? `+${amount}` : String(amount)
}

export default function PlayerModal({
  video,
  playlist = [],
  currentIndex = 0,
  onSelectVideo,
  startTime = null,
  resumePlayback = true,
  subtitleEnabled = false,
  onClose,
  hotkeys = null,
  showHotkeyHint = true,
}) {
  const isOpen = Boolean(video)
  const [player, setPlayer] = useState(null)
  const activePlaybackRef = useRef(null)
  const stopSourceRef = useRef(null)
  const stopSubtitlesRef = useRef(null)
  const [videoContainer, setVideoContainer] = useState(null)
  const onEndedRef = useRef(null)
  const panelActions = useRef({})
  const onCloseRef = useRef(onClose)
  const hotkeyMapRef = useRef(new Map())
  const screenshotInFlightRef = useRef(false)
  const lastScreenshotAtRef = useRef(0)
  const screenshotNoticeTimerRef = useRef(null)
  const [playbackInfo, setPlaybackInfo] = useState(null)
  const [playbackError, setPlaybackError] = useState('')
  const [subtitleStatus, setSubtitleStatus] = useState('')
  const [subtitleRevision, setSubtitleRevision] = useState(0)
  const [subtitleSettingsHost, setSubtitleSettingsHost] = useState(null)
  const [subtitleSettingsOpen, setSubtitleSettingsOpen] = useState(false)
  const [loadingPlayback, setLoadingPlayback] = useState(false)
  const [startupFinishedVideo, setStartupFinishedVideo] = useState(null)
  const [screenshotNotice, setScreenshotNotice] = useState('')
  const [hotkeyHintVisible, setHotkeyHintVisible] = useState(false)
  const [seekBarHost, setSeekBarHost] = useState(null)
  const [timelineDuration, setTimelineDuration] = useState(0)
  const normalizedHotkeys = useMemo(() => parsePlayerHotkeys(hotkeys), [hotkeys])
  const hotkeyHintLines = useMemo(() => {
    const lines = normalizedHotkeys.map((item) => {
      const key = formatPlayerHotkeyKey(item.key)
      const amount = formatSignedAmount(item.amount)
      if (item.action === PLAYER_HOTKEY_ACTIONS.SEEK) {
        return zh(`${key}：进度 ${amount} 秒`, `${key}: Seek ${amount} seconds`)
      }
      if (item.action === PLAYER_HOTKEY_ACTIONS.VOLUME) {
        return zh(`${key}：音量 ${amount}%`, `${key}: Volume ${amount}%`)
      }
      return zh(`${key}：截图`, `${key}: Screenshot`)
    })
    lines.push(zh('空格：暂停/继续', 'Space: Pause/Resume'))
    lines.push(
      zh(
        '鼠标滚轮：向下快进 / 向上后退 3 秒',
        'Mouse wheel: down forward / up backward 3 seconds'
      )
    )
    lines.push(zh('Ctrl + 滚轮：缩放画面', 'Ctrl + wheel: Zoom picture'))
    lines.push(zh('ESC：退出播放器', 'ESC: Close player'))
    lines.push(
      zh(
        '你可在「设置 → 播放器 → 网页播放器」里关闭此信息显示',
        'You can hide this message under Settings → Player → Web Player.'
      )
    )
    const panelHint = (action) =>
      normalizedHotkeys
        .filter((item) => item.action === action)
        .map(
          (item) => formatPlayerHotkeyKey(item.key) + zh('：', ': ') + PLAYER_ACTION_LABELS[action]
        )
    lines.push(
      ...panelHint(PLAYER_HOTKEY_ACTIONS.TOGGLE_PLAYLIST),
      ...panelHint(PLAYER_HOTKEY_ACTIONS.TOGGLE_SCREENSHOTS),
      ...panelHint(PLAYER_HOTKEY_ACTIONS.PREVIOUS_SCREENSHOT),
      ...panelHint(PLAYER_HOTKEY_ACTIONS.NEXT_SCREENSHOT),
      zh('右键点击截图：删除截图', 'Right-click a screenshot to delete it')
    )
    return lines
  }, [normalizedHotkeys])
  function seekShot(index) {
    const playback = activePlaybackRef.current
    if (!playback || playback.video !== video || !player || player.isDisposed()) return
    if (shots?.items?.[index]) player.currentTime(shots.items[index].second)
    else {
      const message =
        index < 0
          ? zh('没有上一张截图', 'No previous screenshot')
          : zh('没有下一张截图', 'No next screenshot')
      if (screenshotNoticeTimerRef.current !== null) {
        window.clearTimeout(screenshotNoticeTimerRef.current)
      }
      setScreenshotNotice(message)
      screenshotNoticeTimerRef.current = window.setTimeout(() => {
        setScreenshotNotice('')
        screenshotNoticeTimerRef.current = null
      }, 1600)
    }
  }
  async function deleteShot(item) {
    const playback = activePlaybackRef.current
    try {
      await useStore.getState().deleteVideoScreenshot(video.id, item)
      if (activePlaybackRef.current === playback) shots?.refresh?.()
    } catch {
      if (screenshotNoticeTimerRef.current !== null) {
        window.clearTimeout(screenshotNoticeTimerRef.current)
      }
      setScreenshotNotice(zh('删除截图失败', 'Failed to delete screenshot'))
      screenshotNoticeTimerRef.current = window.setTimeout(() => {
        setScreenshotNotice('')
        screenshotNoticeTimerRef.current = null
      }, 1600)
    }
  }
  const selectedSource = useMemo(() => {
    if (playbackInfo?.video !== video) return null
    return selectPlaybackSource(playbackInfo, document.createElement('video'))
  }, [playbackInfo, video])
  const shots = usePlaybackScreenshots(selectedSource?.src ? video?.id : null, player)
  const pendingShots = playbackInfo?.video !== video || (selectedSource?.src && shots?.loading)
  const panels = usePlayerPanels(
    isOpen,
    playlist.length > 1,
    pendingShots ? null : (shots?.items?.length || 0) > 0
  )
  const { playerWindow, fullscreen } = panels
  useLayoutEffect(() => {
    panelActions.current = {
      [PLAYER_HOTKEY_ACTIONS.TOGGLE_PLAYLIST]: panels.toggleList,
      [PLAYER_HOTKEY_ACTIONS.TOGGLE_SCREENSHOTS]: panels.toggleShots,
      [PLAYER_HOTKEY_ACTIONS.PREVIOUS_SCREENSHOT]: () =>
        seekShot(previousScreenshot(shots?.items || [], player?.currentTime?.() || 0)),
      [PLAYER_HOTKEY_ACTIONS.NEXT_SCREENSHOT]: () =>
        seekShot(currentScreenshot(shots?.items || [], player?.currentTime?.() || 0) + 1),
      captured: () => {
        shots?.refresh?.()
        if (!(shots?.items?.length) && !panels.shots) panels.toggleShots()
      },
      fullscreen: panels.changeFullscreen,
    }
  })
  const chapters = useMemo(() => {
    if (playbackInfo?.video !== video) return []
    return normalizePlaybackChapters(playbackInfo?.chapters)
  }, [playbackInfo, video])

  useEffect(() => {
    if (!player || player.isDisposed()) return
    player.javbossChapters = chapters
  }, [player, chapters])

  useEffect(() => {
    onEndedRef.current = () => {
      if (currentIndex + 1 < playlist.length) onSelectVideo?.(currentIndex + 1)
    }
  }, [currentIndex, playlist.length, onSelectVideo])

  useEffect(() => {
    setHotkeyHintVisible(false)
    if (!showHotkeyHint || !video?.id || !selectedSource?.src) return undefined

    setHotkeyHintVisible(true)
    const timer = window.setTimeout(() => setHotkeyHintVisible(false), HOTKEY_HINT_DURATION_MS)
    return () => window.clearTimeout(timer)
  }, [selectedSource?.src, showHotkeyHint, video?.id])

  useEffect(() => {
    hotkeyMapRef.current = new Map(normalizedHotkeys.map((item) => [item.key, item]))
  }, [normalizedHotkeys])

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    return () => {
      if (screenshotNoticeTimerRef.current !== null) {
        window.clearTimeout(screenshotNoticeTimerRef.current)
        screenshotNoticeTimerRef.current = null
      }
    }
  }, [video?.id, video?.location_id])

  useEffect(() => {
    if (!video?.id) {
      setPlaybackInfo(null)
      setPlaybackError('')
      setLoadingPlayback(false)
      setScreenshotNotice('')
      return
    }

    let cancelled = false
    setLoadingPlayback(true)
    setPlaybackError('')
    setPlaybackInfo(null)
    setScreenshotNotice('')

    fetchPlaybackInfo(video.id, { locationId: video.location_id })
      .then((info) => {
        if (cancelled) return
        setPlaybackInfo({ ...info, video })
      })
      .catch((err) => {
        if (cancelled) return
        const message = getErrorMessage(err)
        setPlaybackError(message)
        setPlaybackInfo({ video, sources: [] })
      })
      .finally(() => {
        if (cancelled) return
        setLoadingPlayback(false)
      })

    return () => {
      cancelled = true
    }
  }, [video])

  useEffect(() => {
    if (!isOpen || !videoContainer) return

    // Video.js removes its element on dispose; let React own only the container.
    const videoElement = document.createElement('video-js')
    videoElement.classList.add('video-js', 'vjs-big-play-centered', 'h-full', 'w-full')
    videoElement.setAttribute('playsinline', '')
    videoContainer.appendChild(videoElement)
    const getAutoGainWorkKey = () =>
      autoGainWorkKeyOf(activePlaybackRef.current?.video || video)
    const player = videojs(videoElement, {
      language: 'zh-CN',
      languages: PLAYER_LANGUAGES,
      persistTextTrackSettings: true,
      textTrackSettings: { componentClass: 'JavBossTextTrackSettings' },
      playbackRates: PLAYBACK_RATE_STEPS,
      controlBar: {
        children: [
          'playToggle',
          'skipBackward',
          'skipForward',
          'volumePanel',
          'autoGainButton',
          'currentTimeDisplay',
          'timeDivider',
          'durationDisplay',
          'subsCapsButton',
          'progressControl',
          'liveDisplay',
          'seekToLive',
          'customControlSpacer',
          'playbackRateMenuButton',
          'chaptersButton',
          'descriptionsButton',
          'audioTrackButton',
          'pictureInPictureToggle',
          'fullscreenToggle',
        ],
        progressControl: {
          componentClass: 'JavBossPreviewProgressControl',
          seekBar: {
            playProgressBar: { timeTooltip: false },
            mouseTimeDisplay: {
              componentClass: 'JavBossPreviewDisplay',
              timeTooltip: { componentClass: 'JavBossPreviewTimeTooltip' },
            },
          },
        },
        subsCapsButton: { componentClass: 'JavBossSubtitleButton' },
        playbackRateMenuButton: { componentClass: 'JavBossPlaybackRateButton' },
        autoGainButton: { componentClass: 'JavBossAutoGainButton', getWorkKey: getAutoGainWorkKey },
        currentTimeDisplay: { componentClass: 'JavBossCurrentTimeDisplay' },
        remainingTimeDisplay: false,
      },
      controls: false,
      autoplay: false,
      preload: 'auto',
      errorDisplay: false,
    })

    setPlayer(player)
    const playerEl = player.el()
    const subtitleSettings = player.getChild('textTrackSettings')
    // Put React's per-video setting inside the native dialog, so it shares
    // Video.js's fullscreen container, scrolling and keyboard handling.
    const settingsHost = document.createElement('div')
    settingsHost.className = 'player-subtitle-offset-settings-host'
    // Keep Video.js's global style controls separate from per-video offsets.
    subtitleSettings.contentEl().appendChild(settingsHost)
    setSubtitleSettingsHost(settingsHost)
    subtitleSettings.on('modalopen', () => setSubtitleSettingsOpen(true))
    subtitleSettings.on('modalclose', () => setSubtitleSettingsOpen(false))
    // The native dialog has no outside-click option. Consume the click before
    // it reaches playback controls, then use its normal close behavior.
    const closeSubtitleSettingsOutside = (event) => {
      if (!subtitleSettings.opened() || subtitleSettings.el().contains(event.target)) return
      event.preventDefault()
      event.stopPropagation()
      subtitleSettings.close()
    }
    playerEl.addEventListener('click', closeSubtitleSettingsOutside, true)
    const savedVolume = (() => {
      try {
        const raw = localStorage.getItem(VOLUME_STORAGE_KEY)
        if (raw == null) return null
        const value = Number.parseFloat(raw)
        return Number.isFinite(value) ? value : null
      } catch {
        return null
      }
    })()

    let detachAutoGain = () => {}
    player.ready(() => {
      detachAutoGain = attachAutoVolumeGain(player, getAutoGainWorkKey)
    })

    if (savedVolume != null) {
      player.volume(Math.min(1, Math.max(0, savedVolume)))
    }

    const seekBy = (offsetSeconds) => {
      if (!activePlaybackRef.current) return
      const current = player.currentTime() || 0
      const duration = player.duration()
      let next = current + offsetSeconds
      if (Number.isFinite(duration)) {
        next = Math.min(Math.max(0, next), duration)
      } else {
        next = Math.max(0, next)
      }
      player.currentTime(next)
    }

    const adjustVolume = (delta) => {
      const current = player.volume()
      const next = Math.min(1, Math.max(0, current + delta))
      player.volume(next)
    }

    let videoZoom = 1
    const applyZoom = (value) => {
      const next = Math.min(3, Math.max(1, Math.round(value * 100) / 100))
      if (Math.abs(next - videoZoom) < 0.001) return
      videoZoom = next
      const videoEl = playerEl?.querySelector('video')
      if (!videoEl) return
      videoEl.style.transformOrigin = 'center center'
      videoEl.style.transform = videoZoom > 1.001 ? `scale(${videoZoom})` : ''
    }
    const resetZoom = () => applyZoom(1)

    const cycleTextTrack = (direction) => {
      const tracks = Array.from(player.textTracks()).filter(
        (track) => track.kind === 'subtitles' || track.kind === 'captions'
      )
      if (!tracks.length) return
      const current = tracks.findIndex((track) => track.mode === 'showing')
      const next =
        current < 0
          ? direction > 0
            ? 0
            : tracks.length - 1
          : (current + direction + tracks.length) % tracks.length
      tracks.forEach((track, index) => {
        track.mode = index === next ? 'showing' : 'disabled'
      })
    }

    const cycleAudioTrack = (direction) => {
      const tracks = player.audioTracks?.()
      if (!tracks || tracks.length < 2) return
      const list = Array.from(tracks)
      const current = list.findIndex((track) => track.enabled)
      const next =
        current < 0
          ? direction > 0
            ? 0
            : list.length - 1
          : (current + direction + list.length) % list.length
      list.forEach((track, index) => {
        track.enabled = index === next
      })
    }

    const captureScreenshot = () => {
      const playback = activePlaybackRef.current
      if (!playback || screenshotInFlightRef.current) return
      // Throttle bursts from rapid hotkey presses or automated seeks.
      const now = Date.now()
      if (now - lastScreenshotAtRef.current < 800) return
      lastScreenshotAtRef.current = now
      const { video, locationId } = playback
      const second = Math.max(0, Number(player.currentTime()) || 0)
      const showNotice = (message, duration = 1600) => {
        // Ignore failures from a previous video or a closed player.
        if (player.isDisposed() || activePlaybackRef.current !== playback) return
        if (screenshotNoticeTimerRef.current !== null) {
          window.clearTimeout(screenshotNoticeTimerRef.current)
        }
        setScreenshotNotice(message)
        screenshotNoticeTimerRef.current = window.setTimeout(() => {
          setScreenshotNotice('')
          screenshotNoticeTimerRef.current = null
        }, duration)
      }
      screenshotInFlightRef.current = true
      showNotice(zh('已截图', 'Screenshot taken'))
      createVideoScreenshot(video.id, { second, locationId })
        .then(() => {
          if (activePlaybackRef.current !== playback) return
          panelActions.current.captured?.()
        })
        .catch((err) => {
          console.error(zh('截图失败', 'Failed to capture screenshot'), err)
          showNotice(zh('截图失败', 'Screenshot failed'), 3000)
        })
        .finally(() => {
          screenshotInFlightRef.current = false
        })
    }

    const handleKeyDown = (event) => {
      if (subtitleSettings.opened()) return
      const target = event.target
      if (
        target instanceof Element &&
        (target.isContentEditable ||
          target.closest('input, textarea, select, [contenteditable="true"]'))
      ) {
        return
      }
      const key = normalizePlayerHotkeyKey(event.key || '')
      const configured = hotkeyMapRef.current.get(key)
      const markHandled = () => {
        event.preventDefault()
        event.stopPropagation()
      }
      const modified =
        event.ctrlKey || event.altKey || event.metaKey || (event.shiftKey && key.length !== 1)
      if (configured) {
        const panelAction = panelActions.current[configured.action]
        if (panelAction && modified) return
        markHandled()
        if (configured.action === PLAYER_HOTKEY_ACTIONS.SEEK) {
          seekBy(configured.amount)
        } else if (configured.action === PLAYER_HOTKEY_ACTIONS.VOLUME) {
          adjustVolume(configured.amount / 100)
        } else if (configured.action === PLAYER_HOTKEY_ACTIONS.SCREENSHOT) {
          if (!event.repeat) captureScreenshot()
        } else if (
          panelAction &&
          (!event.repeat ||
            configured.action === PLAYER_HOTKEY_ACTIONS.PREVIOUS_SCREENSHOT ||
            configured.action === PLAYER_HOTKEY_ACTIONS.NEXT_SCREENSHOT)
        ) {
          panelAction()
        }
        return
      }
      if (key === 'Tab' && !modified) {
        markHandled()
        if (!event.repeat) setHotkeyHintVisible((visible) => !visible)
        return
      }
      switch (key) {
        case ' ':
        case 'Spacebar': {
          markHandled()
          if (!activePlaybackRef.current) return
          if (player.paused()) {
            player.play()
          } else {
            player.pause()
          }
          break
        }
        case 'Escape':
          markHandled()
          onCloseRef.current?.()
          break
        default:
          return
      }
    }

    const wheelAccumulators = { seek: 0, volume: 0, zoom: 0, textTrack: 0, audioTrack: 0 }
    const normalizeWheelDelta = (event) => {
      if (event.deltaMode === 1) return event.deltaY * (WHEEL_THRESHOLD / 3)
      if (event.deltaMode === 2) return event.deltaY * WHEEL_THRESHOLD
      return event.deltaY
    }
    const wheelSteps = (zone, delta) => {
      wheelAccumulators[zone] += delta
      const steps = Math.trunc(wheelAccumulators[zone] / WHEEL_THRESHOLD)
      if (steps !== 0) wheelAccumulators[zone] -= steps * WHEEL_THRESHOLD
      return steps
    }

    const handleWheel = (event) => {
      if (subtitleSettings.opened()) return
      if (!activePlaybackRef.current) return
      const target = event.target
      if (
        target instanceof Element &&
        (target.isContentEditable ||
          target.closest(
            'input, textarea, select, [contenteditable="true"], .vjs-menu, .vjs-text-track-settings, .player-subtitle-offset-settings'
          ))
      ) {
        return
      }
      const delta = normalizeWheelDelta(event)
      if (!Number.isFinite(delta) || delta === 0) return
      const el = target instanceof Element ? target : null
      // Ctrl/Cmd + 滚轮：缩放画面（普通滚轮留给快进/快退）。
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        if (el?.closest('button, .vjs-button, .vjs-volume-panel, .vjs-playback-rate, .vjs-subs-caps-button, .vjs-audio-button')) {
          return
        }
        const steps = wheelSteps('zoom', delta)
        if (steps) applyZoom(videoZoom + steps * WHEEL_ZOOM_STEP)
        return
      }
      if (event.altKey) return
      event.preventDefault()
      if (el?.closest('.vjs-playback-rate')) return
      // 音量条：向下 +5%、向上 -5%
      if (el?.closest('.vjs-volume-panel, .vjs-volume-bar, .vjs-volume-control') && !el.closest('.vjs-mute-control')) {
        const steps = wheelSteps('volume', delta)
        if (steps) adjustVolume(steps * WHEEL_VOLUME_STEP)
        return
      }
      // 字幕/音轨按钮：向下切下一条、向上切上一条
      if (el?.closest('.vjs-subs-caps-button')) {
        const steps = wheelSteps('textTrack', delta)
        if (steps) cycleTextTrack(Math.sign(steps))
        return
      }
      if (el?.closest('.vjs-audio-button')) {
        const steps = wheelSteps('audioTrack', delta)
        if (steps) cycleAudioTrack(Math.sign(steps))
        return
      }
      // 按钮不响应快进/快退；画面、底部黑边、进度条可滚轮。
      if (el?.closest('button, .vjs-button, [role="button"], .vjs-menu-button')) return
      const steps = wheelSteps('seek', delta)
      if (steps) seekBy(steps * WHEEL_SEEK_SECONDS)
    }

    const focusPlayer = () => {
      playerEl?.focus({ preventScroll: true })
    }

    if (playerEl && !playerEl.hasAttribute('tabindex')) {
      playerEl.setAttribute('tabindex', '-1')
    }

    window.addEventListener('keydown', handleKeyDown, true)
    playerEl.addEventListener('wheel', handleWheel, { passive: false })

    const handleVolumeChange = () => {
      try {
        localStorage.setItem(VOLUME_STORAGE_KEY, String(player.volume()))
      } catch {
        return
      }
    }

    const handleFullscreen = () => {
      panelActions.current.fullscreen?.(player.isFullscreen())
      focusPlayer()
    }
    player.ready(focusPlayer)
    player.on('fullscreenchange', handleFullscreen)
    player.on('volumechange', handleVolumeChange)
    player.on('loadstart', resetZoom)

    return () => {
      // Stop per-video work before disposing the shared player, including on unmount.
      detachAutoGain()
      stopSourceRef.current?.()
      setSubtitleSettingsOpen(false)
      setSubtitleSettingsHost((current) => (current === settingsHost ? null : current))
      window.removeEventListener('keydown', handleKeyDown, true)
      playerEl.removeEventListener('wheel', handleWheel)
      playerEl.removeEventListener('click', closeSubtitleSettingsOutside, true)
      player.off('fullscreenchange', handleFullscreen)
      player.off('volumechange', handleVolumeChange)
      player.off('loadstart', resetZoom)
      // Release the media decoder / MSE buffers before disposing video.js.
      const mediaEl = playerEl?.querySelector('video')
      if (mediaEl) {
        try {
          mediaEl.pause()
          mediaEl.removeAttribute('src')
          mediaEl.load()
        } catch {
          // ignore release errors
        }
      }
      player.dispose()
      setPlayer((current) => (current === player ? null : current))
    }
  }, [isOpen, videoContainer])

  useEffect(() => {
    if (!player || player.isDisposed()) {
      setSeekBarHost(null)
      setTimelineDuration(0)
      return undefined
    }
    let disposed = false
    const sync = () => {
      if (disposed || player.isDisposed()) return
      const holder = player.el()?.querySelector('.vjs-progress-holder')
      if (holder) {
        setSeekBarHost((current) => (current === holder ? current : holder))
      }
      const duration = Number(player.duration())
      setTimelineDuration(Number.isFinite(duration) && duration > 0 ? duration : 0)
    }
    sync()
    player.ready(sync)
    player.on('durationchange', sync)
    player.on('loadedmetadata', sync)
    return () => {
      disposed = true
      if (!player.isDisposed()) {
        player.off('ready', sync)
        player.off('durationchange', sync)
        player.off('loadedmetadata', sync)
      }
    }
  }, [player])

  useEffect(() => {
    if (!player || player.isDisposed() || chapters.length === 0) return undefined
    const vtt = buildChaptersVTT(chapters, Number(video?.duration_sec) || 0)
    if (!vtt) return undefined
    const url = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }))
    const trackElement = player.addRemoteTextTrack(
      {
        kind: 'chapters',
        label: zh('章节', 'Chapters'),
        language: 'zh-CN',
        src: url,
        default: false,
      },
      true
    )
    const track = trackElement?.track || trackElement
    const syncChaptersButton = () => {
      if (player.isDisposed()) return
      const button = player.getChild('controlBar')?.getChild('chaptersButton')
      button?.update?.()
    }
    track?.addEventListener?.('load', syncChaptersButton)
    player.ready(syncChaptersButton)
    syncChaptersButton()
    return () => {
      track?.removeEventListener?.('load', syncChaptersButton)
      if (!player.isDisposed() && track) {
        try {
          player.removeRemoteTextTrack(track)
        } catch {
          // Player teardown may have already removed the track.
        }
      }
      URL.revokeObjectURL(url)
    }
  }, [player, chapters, video?.duration_sec])

  useEffect(() => {
    if (!player || player.isDisposed() || loadingPlayback || !video || !selectedSource?.src) return

    const playback = {
      video,
      locationId: playbackInfo.location_id || video.location_id,
    }
    activePlaybackRef.current = playback
    const previewDisplay = player
      .getChild('controlBar')
      .getChild('progressControl')
      .getChild('seekBar')
      .getChild('mouseTimeDisplay')
    previewDisplay?.setSource({
      id: video.id,
      locationId: playback.locationId,
    })
    setStartupFinishedVideo(null)
    const finishStartup = () => {
      if (activePlaybackRef.current === playback) setStartupFinishedVideo(video)
    }
    player.on('playing', finishStartup)
    player.controls(true)
    // startBrowserPlayback restores the position before requesting playback.
    player.autoplay(false)
    const stopWatchTracking = startWatchTracking(player, {
      create: () => createPlaybackSession(video.id, playback.locationId),
      report: (session, total) => reportPlaybackSession(video.id, session, total),
    })
    const resume = createBrowserResume({
      videoId: video.id,
      locationId: playback.locationId,
      enabled: resumePlayback,
    })
    const hasExplicitStart = startTime != null && Number.isFinite(Number(startTime))
    const stopPlayback = startBrowserPlayback(
      player,
      selectedSource,
      playbackInfo.sources.find((source) => source.kind === 'hls'),
      hasExplicitStart ? startTime : resume.position,
      (error) => {
        if (activePlaybackRef.current !== playback) return
        const message = error.message || zh('视频播放失败', 'Video playback failed')
        setPlaybackError(message)
      },
      {
        resume: !hasExplicitStart,
        onPosition: resume.record,
        onEnded: resume.complete,
        onAutoplayBlocked: finishStartup,
        beforeTranscode: async () => {
          const tools = await fetchTools()
          if (!tools.ffmpeg?.installed && !tools.ffmpeg?.upgrade_available) {
            throw new Error(
              zh(
                '此视频需要转码播放，但尚未安装 FFmpeg。请前往「设置 → 工具」下载 FFmpeg，安装完成后重新打开视频。',
                'This video requires transcoding, but FFmpeg is not installed. Download FFmpeg in Settings → Tools, then reopen the video after installation.'
              )
            )
          }
        },
      }
    )
    window.addEventListener('pagehide', resume.flush)
    const handleEnded = () => onEndedRef.current?.()
    player.on('ended', handleEnded)

    const stop = () => {
      if (activePlaybackRef.current !== playback) return
      activePlaybackRef.current = null
      previewDisplay?.setSource(null)
      stopSourceRef.current = null
      player.getChild('textTrackSettings')?.close()
      stopSubtitlesRef.current?.()
      stopWatchTracking()
      stopPlayback()
      resume.flush()
      window.removeEventListener('pagehide', resume.flush)
      player.off('ended', handleEnded)
      player.off('playing', finishStartup)
      player.autoplay(false)
      player.pause()
      player.controls(false)
      // Unload the old source and its handler even if the next info request fails.
      // reset() keeps the player/fullscreen container but resets audio and rate settings.
      const volume = player.volume()
      const muted = player.muted()
      const playbackRate = player.playbackRate()
      player.reset()
      player.volume(volume)
      player.muted(muted)
      player.playbackRate(playbackRate)
    }
    stopSourceRef.current = stop
    return stop
  }, [player, video, startTime, resumePlayback, selectedSource, playbackInfo, loadingPlayback])

  // Reload only the subtitle track after an offset change, preserving playback.
  useEffect(() => {
    setSubtitleStatus('')
    const playback = activePlaybackRef.current
    if (!playback || playback.video !== video || player?.isDisposed()) return
    let resultTimer = null
    const stopLoading = startSubtitleLoading(player, {
      autoDownload: subtitleEnabled,
      getSettings: (signal) => fetchVideoSubtitleSettings(video.id, signal),
      saveSelection: (track) => useStore.getState().saveSubtitleSettings(video.id, { track }),
      // Always ask for existing subtitles; the server gates online downloads.
      resolve: (signal, manual, options) =>
        resolveVideoSubtitle(video.id, playback.locationId, signal, manual, options),
      onStatus: (status) => {
        if (activePlaybackRef.current !== playback) return
        window.clearTimeout(resultTimer)
        setSubtitleStatus(status)
        if (status && status !== 'searching' && status !== 'disabled') {
          resultTimer = window.setTimeout(() => {
            if (activePlaybackRef.current === playback) setSubtitleStatus('')
          }, SUBTITLE_RESULT_DURATION_MS)
        }
      },
    })
    const stop = () => {
      window.clearTimeout(resultTimer)
      stopLoading()
    }
    stopSubtitlesRef.current = stop
    return () => {
      stop()
      if (stopSubtitlesRef.current === stop) stopSubtitlesRef.current = null
    }
  }, [
    player,
    video,
    subtitleEnabled,
    subtitleRevision,
    selectedSource,
    playbackInfo,
    loadingPlayback,
    startTime,
    resumePlayback,
  ])

  if (!video) return null

  const displayName = getVideoDisplayName(video)
  const startupPending =
    !playbackError &&
    (loadingPlayback ||
      playbackInfo?.video !== video ||
      (selectedSource?.src && startupFinishedVideo !== video))
  const loadingOverlay = startupPending ? (
    <div
      data-player-loading
      role="status"
      className="player-loading absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 text-sm text-slate-300"
    >
      <CircularProgress size={28} thickness={3} color="inherit" aria-hidden="true" />
      {zh('正在加载视频…', 'Loading video...')}
    </div>
  ) : null
  const subtitleStatusText =
    {
      searching: zh('正在查找字幕…', 'Finding subtitles...'),
      ready: zh('字幕已加载', 'Subtitles loaded'),
      existing: zh('检测到已有字幕', 'Existing subtitles detected'),
      not_found: zh('未找到中文字幕', 'No Chinese subtitles found'),
      ambiguous: zh('无法自动匹配字幕', 'Cannot match subtitles automatically'),
      error: zh('字幕下载失败', 'Subtitle download failed'),
      settings_error: zh('字幕选择保存失败', 'Could not save subtitle selection'),
    }[subtitleStatus] || ''

  return (
    <AppModal
      ariaLabel={displayName || zh('视频播放', 'Video playback')}
      backdropColor="rgba(3, 7, 18, 0.78)"
      backdropBlur="6px"
      contentClassName="player-window"
      contentProps={{ style: playerWindow.style, ...playerWindow.pointerProps }}
      onClose={onClose}
      closeDisabled={subtitleSettingsOpen}
      zIndex={1700}
    >
      <div className="flex h-full min-h-0 flex-col p-2">
        <header
          className="player-header flex min-w-0 shrink-0 cursor-move touch-none select-none items-center gap-2"
          onPointerDown={playerWindow.onMoveStart}
          title={zh('拖动标题栏移动播放器', 'Drag the title bar to move the player')}
        >
          <h2
            className="min-w-0 flex-1 truncate text-xs font-semibold leading-4"
            title={displayName}
          >
            {displayName}
          </h2>
          {playlist.length > 1 ? (
            <>
              <button
                type="button"
                aria-label={zh('上一个视频', 'Previous video')}
                title={zh('上一个视频', 'Previous video')}
                disabled={currentIndex === 0}
                onClick={() => onSelectVideo?.(currentIndex - 1)}
                className="player-toolbar-button"
              >
                <SkipPreviousRoundedIcon fontSize="small" />
              </button>
              <span className="shrink-0 text-xs tabular-nums text-zinc-500 dark:text-slate-400">
                {currentIndex + 1} / {playlist.length}
              </span>
              <button
                type="button"
                aria-label={zh('下一个视频', 'Next video')}
                title={zh('下一个视频', 'Next video')}
                disabled={currentIndex === playlist.length - 1}
                onClick={() => onSelectVideo?.(currentIndex + 1)}
                className="player-toolbar-button"
              >
                <SkipNextRoundedIcon fontSize="small" />
              </button>
              <button
                type="button"
                aria-label={zh('播放列表', 'Playlist')}
                title={zh('播放列表', 'Playlist')}
                aria-expanded={Boolean(panels.list)}
                aria-controls="browser-playlist"
                onClick={panels.toggleList}
                className="player-toolbar-button"
              >
                <QueuePlayNextRoundedIcon sx={{ fontSize: 18 }} />
              </button>
            </>
          ) : null}
          <button
            type="button"
            aria-label={zh('关闭', 'Close')}
            title={zh('关闭', 'Close')}
            onClick={onClose}
            className="player-toolbar-button player-close-button"
          >
            <CloseRoundedIcon sx={{ fontSize: 16 }} />
          </button>
        </header>
        <div className="flex min-h-0 min-w-0 flex-1">
          {!fullscreen && panels.list ? (
            <PlaybackPlaylist
              items={playlist.length ? playlist : [video]}
              currentIndex={currentIndex}
              onSelect={onSelectVideo}
              resize={panels.list}
            />
          ) : null}
          <div
            style={{
              '--player-left': (fullscreen && panels.list ? panels.list.width + 8 : 0) + 'px',
              '--player-right': (fullscreen && panels.shots ? panels.shots.width + 8 : 0) + 'px',
            }}
            className={`player-shell relative min-w-0 flex-1 bg-black ${startupPending ? 'player-starting' : ''}`}
          >
            {player && !player.isDisposed() && !playbackError && shots?.items?.length > 0 ? (
              <ScreenshotMarkers shots={shots} />
            ) : null}
            {player && !player.isDisposed() && (() => {
              const controlBar = player.getChild('controlBar')?.el()
              return controlBar ? createPortal(
                <>
                  <button
                    type="button"
                    className="vjs-control vjs-button player-panel-toggle"
                    title={zh('展开/收起播放列表', 'Toggle playlist')}
                    aria-expanded={Boolean(panels.list)}
                    aria-controls="browser-playlist"
                    onClick={panels.toggleList}
                  >
                    <QueuePlayNextRoundedIcon sx={{ fontSize: 19 }} />
                  </button>
                  <button
                    type="button"
                    className="vjs-control vjs-button player-panel-toggle"
                    title={zh('展开/收起视频截图', 'Toggle screenshots')}
                    aria-expanded={Boolean(panels.shots)}
                    aria-controls="browser-screenshots"
                    onClick={panels.toggleShots}
                  >
                    <PhotoLibraryRoundedIcon sx={{ fontSize: 18 }} />
                  </button>
                </>,
                controlBar
              ) : null
            })()}
            {!playbackError && (screenshotNotice || hotkeyHintVisible) ? (
              <div className="pointer-events-none absolute left-3 top-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-col items-start gap-2">
                {screenshotNotice ? (
                  <div className="player-notice px-3 py-1.5 text-sm font-medium">
                    {screenshotNotice}
                  </div>
                ) : null}
                {hotkeyHintVisible ? (
                  <div className="player-notice player-hotkey-hint max-h-[calc(100vh-12rem)] overflow-hidden px-3 py-2 text-xs leading-5">
                    {hotkeyHintLines.map((line, index) => (
                      <div key={`${index}-${line}`}>{line}</div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
            <div ref={setVideoContainer} data-vjs-player className="h-full w-full" />
            {subtitleStatusText &&
            !playbackError &&
            !loadingPlayback &&
            playbackInfo?.video === video &&
            player &&
            !player.isDisposed()
              ? createPortal(
                  <div
                    role="status"
                    aria-atomic="true"
                    className="player-subtitle-status player-notice pointer-events-none absolute bottom-2 left-3 z-10 max-w-[calc(100%-1.5rem)] px-2.5 py-1 text-xs leading-5"
                  >
                    {subtitleStatusText}
                  </div>,
                  player.el()
                )
              : null}
            {player && !player.isDisposed()
              ? createPortal(loadingOverlay, player.el())
              : loadingOverlay}
            {playbackError && player && !player.isDisposed()
              ? createPortal(
                  <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/80 p-6">
                    <div
                      role="alert"
                      className="max-w-lg text-center text-sm leading-6 text-red-200"
                    >
                      {playbackError}
                    </div>
                  </div>,
                  player.el()
                )
              : null}
          </div>
          {!fullscreen && panels.shots ? (
            <PlaybackScreenshots
              shots={shots}
              resize={panels.shots}
              captureKey={(normalizedHotkeys || [])
                .filter((item) => item.action === PLAYER_HOTKEY_ACTIONS.SCREENSHOT)
                .map((item) => formatPlayerHotkeyKey(item.key))
                .join(' / ')}
              onSeek={seekShot}
              onDelete={deleteShot}
            />
          ) : null}
        </div>
      </div>
      {['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw'].map((direction) => (
        <div
          key={direction}
          aria-hidden="true"
          data-player-resize={direction}
          className="player-window-resize"
          onPointerDown={(event) => playerWindow.onResizeStart(event, direction)}
        />
      ))}
      {player && !player.isDisposed() && seekBarHost && timelineDuration > 0 && chapters.length > 0
        ? createPortal(
            <div className="player-seek-chapters">
              {chapters.map((chapter, index) => {
                if (chapter.start <= 0.05) return null
                const left = Math.min(100, Math.max(0, (chapter.start / timelineDuration) * 100))
                const label = chapter.title || zh(`章节 ${index + 1}`, `Chapter ${index + 1}`)
                const timeLabel = formatChapterTime(chapter.start)
                return (
                  <button
                    key={`${chapter.start}-${index}`}
                    type="button"
                    className="player-seek-chapter"
                    style={{ left: `${left}%` }}
                    title={zh(`${label} · ${timeLabel}`, `${label} · ${timeLabel}`)}
                    aria-label={zh(`跳转到章节：${label}`, `Jump to chapter: ${label}`)}
                    onMouseDown={(event) => event.stopPropagation()}
                    onTouchStart={(event) => event.stopPropagation()}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.preventDefault()
                      event.stopPropagation()
                      player.currentTime?.(chapter.start)
                    }}
                  />
                )
              })}
            </div>,
            seekBarHost
          )
        : null}
      {subtitleSettingsOpen && subtitleSettingsHost && player && !player.isDisposed()
        ? createPortal(
            <SubtitleOffsetSettings
              key={video.id}
              video={video}
              onClose={() => player.getChild('textTrackSettings').close()}
              onSaved={() => {
                if (activePlaybackRef.current?.video === video) {
                  setSubtitleRevision((revision) => revision + 1)
                }
              }}
            />,
            subtitleSettingsHost
          )
        : null}
    </AppModal>
  )
}
