export function handleGlassPointerMove(event) {
  const el = event.currentTarget
  const spec = el.querySelector(':scope > .glass-spec')
  if (!spec) return
  const rect = el.getBoundingClientRect()
  spec.style.left = `${event.clientX - rect.left}px`
  spec.style.top = `${event.clientY - rect.top}px`
  spec.style.opacity = '0.85'
}

export function handleGlassPointerLeave(event) {
  const spec = event.currentTarget.querySelector(':scope > .glass-spec')
  if (spec) spec.style.opacity = '0'
}
