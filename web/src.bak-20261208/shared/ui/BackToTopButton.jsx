import { useCallback, useEffect, useRef, useState } from 'react'
import KeyboardArrowUpRoundedIcon from '@mui/icons-material/KeyboardArrowUpRounded'
import { zh } from '@/utils/i18n'

// 回到顶部：滚过一屏才出现，右下角 24px、48px 圆形，点一下 500ms 平滑回顶。
const SHOW_AFTER_RATIO = 1
const SCROLL_DURATION = 500

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

export default function BackToTopButton({ enabled = true }) {
  const [visible, setVisible] = useState(false)
  const animatingRef = useRef(0)

  useEffect(() => {
    if (!enabled) {
      setVisible(false)
      return undefined
    }
    let frame = 0
    const update = () => {
      frame = 0
      // 滚动回顶部的动画期间保持按钮显示，到顶后再淡出。
      if (animatingRef.current) return
      setVisible(window.scrollY > window.innerHeight * SHOW_AFTER_RATIO)
    }
    const onScroll = () => {
      if (frame) return
      frame = window.requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [enabled])

  const handleClick = useCallback(() => {
    const start = window.scrollY
    if (start <= 0 || animatingRef.current) return
    const startedAt = performance.now()
    const step = (now) => {
      const progress = Math.min(1, (now - startedAt) / SCROLL_DURATION)
      window.scrollTo(0, Math.round(start * (1 - easeInOutCubic(progress))))
      if (progress < 1) {
        animatingRef.current = window.requestAnimationFrame(step)
        return
      }
      animatingRef.current = 0
      setVisible(window.scrollY > window.innerHeight * SHOW_AFTER_RATIO)
    }
    animatingRef.current = window.requestAnimationFrame(step)
  }, [])

  useEffect(
    () => () => {
      if (animatingRef.current) window.cancelAnimationFrame(animatingRef.current)
    },
    []
  )

  if (!enabled) return null
  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={zh('回到顶部', 'Back to top')}
      title={zh('回到顶部', 'Back to top')}
      className={`fixed bottom-6 right-[3px] z-40 flex h-11 w-11 items-center justify-center rounded-full border border-white/25 bg-[#f97316] text-white shadow-lg shadow-orange-900/25 transition-all duration-300 hover:-translate-y-1 hover:bg-[#ea580c] hover:shadow-xl hover:shadow-orange-900/30 ${
        visible ? 'pointer-events-auto translate-y-0 opacity-100' : 'pointer-events-none translate-y-2 opacity-0'
      }`}
    >
      <KeyboardArrowUpRoundedIcon sx={{ fontSize: 22 }} />
    </button>
  )
}
