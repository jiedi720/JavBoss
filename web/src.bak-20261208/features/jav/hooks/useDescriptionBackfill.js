import { useEffect } from 'react'
import { apiFetch } from '@/api/client'
import { translateJavDescription } from '@/features/jav/api'
import { useStore } from '@/store'
import { configFlag } from '@/utils/config'

// Translates every rated (>= 2 stars) synopsis that has no Chinese cache yet,
// without waiting for the detail page to be opened. Runs once shortly after the
// app loads and then every ten minutes while it stays open.
export default function useDescriptionBackfill() {
  const enabled = useStore((state) => configFlag(state.config?.jav_description_translation_enabled))
  const automatic = useStore((state) =>
    configFlag(state.config?.jav_description_translation_auto_enabled)
  )
  const minRating = useStore((state) => {
    const raw = Number(state.config?.jav_description_translation_min_rating)
    return Number.isFinite(raw) && raw >= 0 && raw <= 5 ? raw : 2
  })

  useEffect(() => {
    if (!enabled || !automatic) return undefined
    let cancelled = false

    const run = async () => {
      try {
        const res = await apiFetch(`/jav/description-translations/pending?min_rating=${minRating}&limit=40`)
        if (!res.ok) return
        const payload = await res.json()
        const ids = Array.isArray(payload?.ids) ? payload.ids : []
        let failures = 0
        for (const id of ids) {
          if (cancelled) return
          try {
            await translateJavDescription(id, { force: false })
            failures = 0
          } catch {
            failures += 1
            // The provider chain is likely down; stop instead of hammering it.
            if (failures >= 3) return
          }
        }
      } catch {
        // Network hiccups are retried on the next tick.
      }
    }

    const first = window.setTimeout(() => {
      if (!cancelled) void run()
    }, 8000)
    const timer = window.setInterval(() => {
      if (!cancelled) void run()
    }, 10 * 60 * 1000)

    return () => {
      cancelled = true
      window.clearTimeout(first)
      window.clearInterval(timer)
    }
  }, [enabled, automatic, minRating])
}
