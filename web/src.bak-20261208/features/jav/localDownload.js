// 把 NAS 上的视频保存到本机。
// 优先用 File System Access API：用户在设置里选一次目录（默认提示 E: 盘），
// 之后每次下载都直接写进那个目录；浏览器不支持时退回普通下载（进默认下载目录）。

const DB_NAME = 'javboss-local-download'
const STORE = 'handles'
const KEY = 'directory'
export const DEFAULT_HINT = 'E:\\'

// The picker only exists in a secure context: https:// or http://localhost.
// Over plain http://192.168.x.x the browser hides it entirely, which is why the
// settings page has to explain the reason instead of blaming the browser.
const secure = () => typeof window !== 'undefined' && window.isSecureContext !== false

const supported = () =>
  typeof window !== 'undefined' &&
  secure() &&
  typeof window.showDirectoryPicker === 'function'

export const isSecureContext = secure

const openDB = () =>
  new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })

const idb = async (mode, fn) => {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    const store = tx.objectStore(STORE)
    const request = fn(store)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export const isSupported = supported

export async function getDownloadDir() {
  if (!supported()) return null
  try {
    return (await idb('readonly', (store) => store.get(KEY))) || null
  } catch {
    return null
  }
}

async function ensurePermission(handle) {
  if (!handle?.queryPermission) return true
  const opts = { mode: 'readwrite' }
  if ((await handle.queryPermission(opts)) === 'granted') return true
  return (await handle.requestPermission(opts)) === 'granted'
}

export async function chooseDownloadDir() {
  if (!supported()) return null
  const handle = await window.showDirectoryPicker({ id: 'javboss-download', mode: 'readwrite' })
  if (!(await ensurePermission(handle))) return null
  await idb('readwrite', (store) => store.put(handle, KEY))
  return handle
}

export async function clearDownloadDir() {
  try {
    await idb('readwrite', (store) => store.delete(KEY))
  } catch {
    /* ignore */
  }
}

// 保存一个地址到本地目录；返回 'dir'（写进设置目录）或 'browser'（走了浏览器下载）。
export async function saveUrlLocally(url, filename, onProgress) {
  const dir = await getDownloadDir()
  if (dir && (await ensurePermission(dir))) {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const total = Number(res.headers.get('content-length')) || 0
    const fileHandle = await dir.getFileHandle(filename, { create: true })
    const writer = await fileHandle.createWritable()
    let written = 0
    try {
      if (res.body?.getReader) {
        const reader = res.body.getReader()
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          await writer.write(value)
          written += value.length
          onProgress?.(total ? written / total : null)
        }
      } else {
        await writer.write(await res.blob())
      }
    } finally {
      await writer.close()
    }
    return 'dir'
  }
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  return 'browser'
}
