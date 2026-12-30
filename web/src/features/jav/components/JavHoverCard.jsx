import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { fetchJavItem } from '@/features/jav/api'
import JavCard from '@/features/jav/components/JavCard'
import useJavPreviews from '@/features/jav/hooks/useJavPreviews'

const CARD_WIDTH = 220
const OPEN_DELAY = 180
const CLOSE_DELAY = 420
const itemCache = new Map()

// 鼠标移到番号上时弹出这部作品的卡片——直接复用列表里的 JavCard，
// 不再单独维护一套卡片样式。用 portal 渲染到 body，避免被父级 overflow 裁剪。
export default function JavHoverCard({
  javId,
  code,
  children,
  className = '',
  title,
  followCursor = false,
  onOpenItem,
  onOpenIdol,
  onOpenStudio,
  onOpenSeries,
  onOpenTag,
  cardActions = {},
  // 默认 1200 高于普通页面元素；嵌在弹窗里时要由调用方抬高，否则会被弹窗面板盖住。
  zIndex = 1200,
}) {
  const [open, setOpen] = useState(false)
  const [item, setItem] = useState(null)
  const [pos, setPos] = useState(null)
  // 卡片里的女优/片商/系列悬浮卡要靠这几个 loader 拉完整资料（含封面），
  // 不传的话弹层只有名字没有图，看起来像“另做的卡片”。
  const { loadIdolPreview, loadStudioPreview, loadSeriesPreview, handleIdolPreviewUpdated, handleSeriesPreviewUpdated } =
    useJavPreviews()

  const anchorRef = useRef(null)
  const cardRef = useRef(null)
  const openTimer = useRef(null)
  const closeTimer = useRef(null)

  const clearTimers = () => {
    if (openTimer.current) {
      clearTimeout(openTimer.current)
      openTimer.current = null
    }
    if (closeTimer.current) {
      clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }

  useEffect(() => () => clearTimers(), [])

  const place = useCallback(
    (point) => {
      const node = anchorRef.current
      if (!node) return
      const rect = node.getBoundingClientRect()
      const vw = window.innerWidth
      const vh = window.innerHeight
      let left
      let top
      if (followCursor && point) {
        left = point.x + 16
        if (left + CARD_WIDTH > vw - 8) left = Math.max(8, point.x - CARD_WIDTH - 16)
        top = Math.min(Math.max(8, point.y - 24), Math.max(8, vh - 320))
      } else {
        left = rect.right + 12
        if (left + CARD_WIDTH > vw - 8) left = Math.max(8, rect.left - CARD_WIDTH - 12)
        top = Math.min(Math.max(8, rect.top - 24), Math.max(8, vh - 320))
      }
      setPos({ left, top })
    },
    [followCursor]
  )

  const load = useCallback(async () => {
    const id = Number(javId)
    if (!Number.isFinite(id) || id <= 0) return
    if (itemCache.has(id)) {
      setItem(itemCache.get(id))
      return
    }
    try {
      const data = await fetchJavItem(id)
      itemCache.set(id, data)
      setItem(data)
    } catch {
      // 悬浮卡只是辅助信息，取不到就不显示
    }
  }, [javId])

  const handleEnter = (event) => {
    clearTimers()
    const point =
      followCursor && event && Number.isFinite(event.clientX)
        ? { x: event.clientX, y: event.clientY }
        : null
    place(point)
    openTimer.current = setTimeout(() => {
      setOpen(true)
      void load()
    }, OPEN_DELAY)
  }

  const handleMove = (event) => {
    if (!followCursor || !open) return
    place({ x: event.clientX, y: event.clientY })
  }

  const handleItemUpdated = useCallback(
    (updated) => {
      const id = Number(updated?.id || javId)
      if (!Number.isFinite(id) || id <= 0) return
      const previous = itemCache.get(id) || {}
      itemCache.set(id, { ...previous, ...updated })
      setItem((current) => (current && Number(current.id) === id ? { ...current, ...updated } : current))
    },
    [javId]
  )

  // 卡片里的弹层（编辑 JAV / 视频管理 / 下载选文件）和菜单都在 body 上，
  // 鼠标移进去时 onMouseLeave 会先触发；这里检测到有弹层就延迟再判，别把卡片拆了
  // ——否则弹层跟着一起卸载，看起来就是“按钮点了没反应”。
  // 注意排除锚点所在的祖先弹窗：否则卡片嵌在弹窗里时，弹窗自己就会被当成
  // “打开中的浮层”，卡片永远关不掉。
  const hasOpenOverlay = () =>
    [...document.querySelectorAll('[role="dialog"], [role="menu"], .MuiPopover-root, .MuiDialog-root, .MuiMenu-root')].some(
      (node) => !node.contains(anchorRef.current)
    )

  const scheduleClose = () => {
    clearTimers()
    closeTimer.current = setTimeout(() => {
      if (hasOpenOverlay()) {
        scheduleClose()
        return
      }
      // 卡片内评级/刷新导致 DOM 重排时浏览器可能补发一次 mouseleave；指针还在卡片上就别关
      if (cardRef.current?.matches(':hover') || anchorRef.current?.matches(':hover')) return
      setOpen(false)
    }, CLOSE_DELAY)
  }

  const handleLeave = () => {
    scheduleClose()
  }

  // 鼠标进入悬浮卡本身：取消关闭，保证卡里的女优/片商/标签可以继续交互、可以点击
  const handleCardEnter = () => {
    clearTimers()
    setOpen(true)
    if (!item) void load()
  }

  // 卡片实际高度只有挂载后才知道：量一次，把超出视口底部的位置往上收。
  // 相等时返回同一个对象，React 会跳过更新，不会形成循环。
  useEffect(() => {
    if (!open || !item) return
    const node = cardRef.current
    if (!node) return
    const height = node.getBoundingClientRect().height
    if (!height) return
    setPos((current) => {
      if (!current) return current
      const maxTop = Math.max(8, window.innerHeight - height - 8)
      if (current.top <= maxTop) return current
      return { ...current, top: maxTop }
    })
  }, [open, item])

  // 滚动/窗口变化时直接收起，避免卡片停在原地对不上番号
  useEffect(() => {
    if (!open) return
    const close = () => {
      if (hasOpenOverlay()) return
      setOpen(false)
    }
    window.addEventListener('scroll', close, { passive: true, capture: true })
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('scroll', close, { capture: true })
      window.removeEventListener('resize', close)
    }
  }, [open])

  // 点击卡片和番号以外的任何地方都立即收起；否则卡片会一直停在那里。
  useEffect(() => {
    if (!open) return undefined
    const handlePointerDown = (event) => {
      // 编辑 JAV 等弹层挂在 body 上，点击它们内部不应把悬浮卡（及其子弹窗）拆掉
      if (hasOpenOverlay()) return
      const target = event.target
      if (anchorRef.current?.contains(target) || cardRef.current?.contains(target)) return
      clearTimers()
      setOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    return () => document.removeEventListener('pointerdown', handlePointerDown, true)
  }, [open])

  const card =
    open && pos && item
      ? createPortal(
          <div
            style={{
              position: 'fixed',
              left: pos.left,
              top: pos.top,
              width: CARD_WIDTH,
              maxHeight: 'calc(100vh - 16px)',
              overflowX: 'hidden',
              overflowY: 'auto',
              // 要低于 MUI 弹层/对话框（1300），否则编辑 JAV、视频管理会被卡片挡住；
              // 卡片里女优/片商悬浮卡是 1400，仍在本卡片之上。
              zIndex,
            }}
            ref={cardRef}
            role="tooltip"
            onMouseEnter={handleCardEnter}
            onMouseLeave={handleLeave}
            // 播放历史里这一行本身是 <button onClick=打开详情>，React 的合成事件会
            // 穿过 portal 继续冒泡，导致卡片里点任何按钮都顺带把详情页拉出来。
            // 在这里掐断，卡片内部的按钮该干嘛干嘛。
            onClick={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
          >
            <div>
              <JavCard
                {...cardActions}
                item={item}
                portrait
                highSaturationTags={false}
                alwaysExpandFavoriteRating
                detailView={{ onItemUpdated: handleItemUpdated }}
                openJavDetail={onOpenItem ? (jav) => onOpenItem(jav) : undefined}
                onIdolClick={onOpenIdol}
                onStudioClick={onOpenStudio}
                onSeriesClick={onOpenSeries}
                onTagClick={onOpenTag}
                loadIdolPreview={loadIdolPreview}
                loadStudioPreview={loadStudioPreview}
                loadSeriesPreview={loadSeriesPreview}
                onIdolPreviewUpdated={handleIdolPreviewUpdated}
                onSeriesPreviewUpdated={handleSeriesPreviewUpdated}
              />
            </div>
          </div>,
          document.body
        )
      : null

  return (
    <>
      <span
        ref={anchorRef}
        className={className}
        title={title}
        onMouseEnter={handleEnter}
        onMouseMove={handleMove}
        onMouseLeave={handleLeave}
        onFocus={handleEnter}
        onBlur={handleLeave}
      >
        {children ?? code}
      </span>
      {card}
    </>
  )
}
