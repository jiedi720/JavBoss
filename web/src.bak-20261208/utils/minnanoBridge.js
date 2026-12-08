import { parseJavActressHtml } from '@/features/jav/api'

// minnano sits behind Cloudflare and rejects server-side requests. The browser,
// however, already holds the clearance cookie: the installed "JavBoss助手"
// userscript can fetch the page there and hand the markup back to the app, which
// then parses it on the backend. This module wraps that handshake.
const APP_SOURCE = 'javboss-app'
const HELPER_SOURCE = 'javboss-helper'
const MESSAGE_TYPE = 'minnano-fetch'
const MINNANO_ORIGIN = 'https://www.minnano-av.com'

function buildSearchUrl(name) {
  const query = new URLSearchParams({
    search: 'Go',
    search_scope: 'actress',
    search_word: String(name || '').trim(),
  })
  return `${MINNANO_ORIGIN}/search_result.php?${query.toString()}`
}

/**
 * Asks the userscript to fetch a URL and resolves with its markup.
 * Rejects with `helper-unavailable` when no helper answers in time.
 */
export function fetchViaBrowserHelper(url, { timeoutMs = 25000 } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined') {
      reject(new Error('helper-unavailable'))
      return
    }
    const id = `jb-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    let settled = false
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      window.removeEventListener('message', onMessage)
      clearTimeout(timer)
      fn(value)
    }
    const onMessage = (event) => {
      const data = event?.data
      if (!data || data.source !== HELPER_SOURCE || data.type !== MESSAGE_TYPE) return
      if (data.id !== id) return
      if (data.ok)
        finish(resolve, {
          url: data.url || url,
          html: String(data.html || ''),
        })
      else finish(reject, new Error(String(data.error || 'helper-failed')))
    }
    const timer = setTimeout(() => finish(reject, new Error('helper-unavailable')), timeoutMs)
    window.addEventListener('message', onMessage)
    window.postMessage({ source: APP_SOURCE, type: MESSAGE_TYPE, id, url }, '*')
  })
}

/**
 * Full minnano lookup through the browser: search page first, then the profile
 * page the backend pointed at. Returns the same shape as the profile API.
 */
export async function lookupMinnanoWithBrowser(name, { signal } = {}) {
  const searchPage = await fetchViaBrowserHelper(buildSearchUrl(name))
  if (signal?.aborted) throw new Error('aborted')
  let parsed = await parseJavActressHtml(
    { source: 'minnano', name, url: searchPage.url, html: searchPage.html },
    { signal }
  )
  if (!parsed?.profile && parsed?.profile_url) {
    const profilePage = await fetchViaBrowserHelper(parsed.profile_url)
    parsed = await parseJavActressHtml(
      {
        source: 'minnano',
        name,
        url: profilePage.url || parsed.profile_url,
        html: profilePage.html,
      },
      { signal }
    )
  }
  return parsed
}
