import { useEffect, useRef, useState } from 'react'
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded'
import CheckRoundedIcon from '@mui/icons-material/CheckRounded'
import { zh } from '@/utils/i18n'

export async function copyTextToClipboard(value) {
  if (!value) return false
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value)
      return true
    } catch {
      // HTTP 局域网访问时 clipboard API 可能被拒，走 textarea 降级。
    }
  }
  const input = document.createElement('textarea')
  input.value = value
  input.setAttribute('readonly', '')
  input.style.position = 'fixed'
  input.style.opacity = '0'
  document.body.appendChild(input)
  input.select()
  let copied = false
  try {
    copied = document.execCommand('copy')
  } catch {
    copied = false
  }
  input.remove()
  return copied
}

// Same hover-expand + check-mark animation as the JAV cover card code copy button.
export default function CopyInlineButton({
  value,
  title,
  copiedTitle,
  ariaLabel,
  copiedAriaLabel,
  extraClassName = '',
}) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef(null)
  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
    },
    []
  )
  if (!value) return null
  return (
    <button
      type="button"
      title={copied ? copiedTitle || zh('已复制', 'Copied') : title}
      aria-label={
        copied
          ? copiedAriaLabel || zh('已复制', 'Copied')
          : ariaLabel || zh(`复制 ${value}`, `Copy ${value}`)
      }
      onMouseDown={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
      onClick={async (event) => {
        event.preventDefault()
        event.stopPropagation()
        const ok = await copyTextToClipboard(value)
        if (!ok) return
        setCopied(true)
        if (timerRef.current) window.clearTimeout(timerRef.current)
        timerRef.current = window.setTimeout(() => setCopied(false), 1600)
      }}
      onDoubleClick={(event) => event.stopPropagation()}
      className={`inline-flex h-4 shrink-0 items-center justify-center overflow-hidden rounded p-0 transition-all duration-200 ease-out hover:text-blue-600 dark:hover:text-blue-300 ${
        copied
          ? 'pointer-events-auto ml-0.5 w-4 text-emerald-600 opacity-100 dark:text-emerald-400'
          : 'pointer-events-none ml-0 w-0 opacity-0 group-hover/code:pointer-events-auto group-hover/code:ml-0.5 group-hover/code:w-4 group-hover/code:opacity-100 focus-visible:pointer-events-auto focus-visible:ml-0.5 focus-visible:w-4 focus-visible:opacity-100'
      } ${extraClassName}`}
    >
      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center">
        {copied ? (
          <CheckRoundedIcon sx={{ fontSize: 13 }} />
        ) : (
          <ContentCopyRoundedIcon sx={{ fontSize: 12 }} />
        )}
      </span>
    </button>
  )
}
