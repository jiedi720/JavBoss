// Remembered list sort order.
//
// The list toolbars keep the picked order in a "temporary" slot that is cleared
// whenever the view changes (switching tabs, applying a filter, ...). That made
// the choice disappear as soon as the user came back to the same tab, so the
// picked order is also written to localStorage and used as the fallback right
// after the in-session value.
const STORAGE_PREFIX = 'javboss:sort:'

export const SORT_SCOPES = {
  jav: 'jav',
  idol: 'idol',
  // Male actors only offer a subset of the female orders, so they remember
  // their own pick instead of inheriting (for example) a bust order.
  idolMale: 'idolMale',
  studio: 'studio',
  series: 'series',
  video: 'video',
}

// localStorage is synchronous, but reading it on every render is wasteful and
// can throw in private mode, so the last known value is cached per scope.
const cache = new Map()

function storage() {
  try {
    return window.localStorage || null
  } catch {
    return null
  }
}

export function readSortPreference(scope) {
  if (cache.has(scope)) return cache.get(scope)
  let value = ''
  try {
    value = storage()?.getItem(STORAGE_PREFIX + scope) || ''
  } catch {
    value = ''
  }
  cache.set(scope, value)
  return value
}

export function writeSortPreference(scope, value) {
  const clean = String(value || '').trim()
  if ((cache.get(scope) || '') === clean) return
  cache.set(scope, clean)
  try {
    const store = storage()
    if (!store) return
    if (clean) {
      store.setItem(STORAGE_PREFIX + scope, clean)
    } else {
      store.removeItem(STORAGE_PREFIX + scope)
    }
  } catch {
    /* private mode or a full quota: the in-memory cache still works */
  }
}

export function clearSortPreference(scope) {
  writeSortPreference(scope, '')
}

// Picks the order a list should use: the in-session pick wins, then the
// remembered one, then the configured default.
export function preferredSort(tempSort, scope, fallback) {
  const temp = String(tempSort || '').trim()
  if (temp) return temp
  return readSortPreference(scope) || fallback
}
