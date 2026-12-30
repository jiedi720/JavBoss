import { useEffect, useMemo, useRef, useState } from 'react'
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import CheckRoundedIcon from '@mui/icons-material/CheckRounded'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import FormatListBulletedRoundedIcon from '@mui/icons-material/FormatListBulletedRounded'
import ShuffleRoundedIcon from '@mui/icons-material/ShuffleRounded'
import { Tooltip } from '@mui/material'
import { fetchFeaturedMoments } from '@/features/jav/api'
import JavHoverCard from '@/features/jav/components/JavHoverCard'
import { getErrorMessage } from '@/utils/errors'
import { zh } from '@/utils/i18n'

const STORAGE_KEY = 'javboss.featured.groups'
const RANDOM_ORDER_KEY = 'javboss.featured.randomOrder'

function loadRandomOrders() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(RANDOM_ORDER_KEY) || 'null')
    if (Array.isArray(parsed)) return parsed.length ? { all: parsed } : {}
    if (parsed && typeof parsed === 'object') {
      const result = {}
      Object.entries(parsed).forEach(([key, value]) => {
        if (Array.isArray(value) && value.length) result[key] = value
      })
      return result
    }
    return {}
  } catch {
    return {}
  }
}

function loadGroups() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : null
    return {
      groups: Array.isArray(parsed?.groups) ? parsed.groups : [],
      assignments:
        parsed?.assignments && typeof parsed.assignments === 'object' ? parsed.assignments : {},
    }
  } catch {
    return { groups: [], assignments: {} }
  }
}

function momentKey(item) {
  // 归类绑定到番号 + 截图文件：番号不变，换视频版本/换 video_id 后分组仍能对上
  const code = String(item?.code || '').trim().toUpperCase()
  const identity = code || String(item?.video_id || '')
  return `${identity}:${item?.screenshot_name || item?.timestamp || ''}`
}

export default function FeaturedMomentsView({
  query = '',
  onPlayAtTime,
  onOpenItem,
  onOpenIdol,
  onOpenStudio,
  onOpenSeries,
  onOpenTag,
  cardActions,
}) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [state, setState] = useState(loadGroups)
  const [activeGroup, setActiveGroup] = useState('all')
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [editName, setEditName] = useState('')
  const [selectedKeys, setSelectedKeys] = useState([])
  const [randomOrders, setRandomOrders] = useState(loadRandomOrders)
  const createInputRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    fetchFeaturedMoments()
      .then((data) => {
        if (cancelled) return
        setItems(data)
        // 旧版按 video_id 存的归类/随机顺序迁移到「番号:截图」键
        const keyMap = new Map()
        data.forEach((item) => {
          const legacy = `${item.video_id}:${item.screenshot_name}`
          const next = momentKey(item)
          if (legacy !== next) keyMap.set(legacy, next)
        })
        if (keyMap.size) {
          setState((current) => {
            let changed = false
            const assignments = {}
            Object.entries(current.assignments).forEach(([key, value]) => {
              const next = keyMap.get(key) || key
              if (next !== key) changed = true
              assignments[next] = value
            })
            return changed ? { ...current, assignments } : current
          })
          setRandomOrders((current) => {
            let changed = false
            const next = {}
            Object.entries(current).forEach(([groupKey, keys]) => {
              const remapped = keys.map((key) => keyMap.get(key) || key)
              if (remapped.some((key, index) => key !== keys[index])) changed = true
              next[groupKey] = Array.from(new Set(remapped))
            })
            return changed ? next : current
          })
        }
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch {
      // 存储不可用时仍允许本次会话内分组
    }
  }, [state])

  useEffect(() => {
    try {
      const entries = Object.entries(randomOrders).filter(
        ([, value]) => Array.isArray(value) && value.length
      )
      if (entries.length) {
        window.localStorage.setItem(RANDOM_ORDER_KEY, JSON.stringify(Object.fromEntries(entries)))
      } else {
        window.localStorage.removeItem(RANDOM_ORDER_KEY)
      }
    } catch {
      // 存储不可用时随机顺序仅在当前挂载内有效
    }
  }, [randomOrders])

  useEffect(() => {
    if (creating) createInputRef.current?.focus()
  }, [creating])

  const { groups, assignments } = state

  const createGroup = () => {
    const name = newName.trim()
    if (!name) {
      setCreating(false)
      setNewName('')
      return
    }
    const id = `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    setState((current) => ({
      ...current,
      groups: [...current.groups, { id, name }],
    }))
    setNewName('')
    setCreating(false)
    setActiveGroup(id)
  }

  const renameGroup = (id) => {
    const name = editName.trim()
    if (name) {
      setState((current) => ({
        ...current,
        groups: current.groups.map((group) => (group.id === id ? { ...group, name } : group)),
      }))
    }
    setEditingId(null)
    setEditName('')
  }

  const deleteGroup = (id) => {
    setState((current) => {
      const nextAssignments = { ...current.assignments }
      Object.keys(nextAssignments).forEach((key) => {
        if (nextAssignments[key] === id) delete nextAssignments[key]
      })
      return {
        groups: current.groups.filter((group) => group.id !== id),
        assignments: nextAssignments,
      }
    })
    setRandomOrders((current) => {
      if (!(id in current)) return current
      const next = { ...current }
      delete next[id]
      return next
    })
    setActiveGroup((current) => (current === id ? 'all' : current))
  }

  const assign = (key, groupId) => {
    setState((current) => {
      const nextAssignments = { ...current.assignments }
      if (groupId) nextAssignments[key] = groupId
      else delete nextAssignments[key]
      return { ...current, assignments: nextAssignments }
    })
  }

  const toggleSelect = (key) => {
    setSelectedKeys((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key]
    )
  }

  const batchAssign = (groupId) => {
    if (!selectedKeys.length) return
    setState((current) => {
      const nextAssignments = { ...current.assignments }
      selectedKeys.forEach((key) => {
        if (groupId) nextAssignments[key] = groupId
        else delete nextAssignments[key]
      })
      return { ...current, assignments: nextAssignments }
    })
  }

  const filtered = useMemo(() => {
    const needle = String(query || '').trim().toLowerCase()
    return items.filter((item) => {
      const key = momentKey(item)
      if (activeGroup === 'ungrouped' && assignments[key]) return false
      if (activeGroup !== 'all' && activeGroup !== 'ungrouped' && assignments[key] !== activeGroup) {
        return false
      }
      if (!needle) return true
      return [item.code, item.title, item.zh_title, item.filename, item.timestamp]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle))
    })
  }, [items, query, activeGroup, assignments])

  const groupRandomOrder = randomOrders[activeGroup] || null

  const shuffleItems = () => {
    const keys = filtered.map(momentKey)
    for (let i = keys.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[keys[i], keys[j]] = [keys[j], keys[i]]
    }
    setRandomOrders((current) => ({ ...current, [activeGroup]: keys }))
  }

  const restoreDefaultOrder = () => {
    setRandomOrders((current) => {
      if (!(activeGroup in current)) return current
      const next = { ...current }
      delete next[activeGroup]
      return next
    })
  }

  const displayItems = useMemo(() => {
    if (!groupRandomOrder) return filtered
    const rank = new Map(groupRandomOrder.map((key, index) => [key, index]))
    return [...filtered].sort(
      (a, b) =>
        (rank.get(momentKey(a)) ?? Number.MAX_SAFE_INTEGER) -
        (rank.get(momentKey(b)) ?? Number.MAX_SAFE_INTEGER)
    )
  }, [filtered, groupRandomOrder])

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((item) => selectedKeys.includes(momentKey(item)))

  const groupCounts = useMemo(() => {
    const counts = { all: items.length, ungrouped: 0 }
    groups.forEach((group) => {
      counts[group.id] = 0
    })
    items.forEach((item) => {
      const id = assignments[momentKey(item)]
      if (id && counts[id] !== undefined) counts[id] += 1
      else counts.ungrouped += 1
    })
    return counts
  }, [items, groups, assignments])

  const orderedGroups = useMemo(
    () =>
      [...groups].sort(
        (a, b) =>
          (groupCounts[b.id] || 0) - (groupCounts[a.id] || 0) ||
          String(a.name).localeCompare(String(b.name), 'zh')
      ),
    [groups, groupCounts]
  )

  const play = (item) => {
    if (!item?.video) return
    onPlayAtTime?.(item.video, item.second)
  }

  const chipClass = (active) =>
    `inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-all duration-200 ${
      active
        ? 'bg-gradient-to-r from-blue-600 to-indigo-500 text-white shadow-sm shadow-blue-500/25'
        : 'border border-gray-200/90 bg-white/90 text-gray-700 hover:border-blue-300 hover:bg-blue-50/70 hover:text-blue-700 dark:border-ui-border dark:bg-ui-surface dark:text-ui-secondary dark:hover:border-blue-800 dark:hover:bg-blue-950/40 dark:hover:text-blue-300'
    }`

  const countClass = (active) =>
    `rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums transition-opacity duration-200 ${
      active ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-500 dark:bg-ui-muted dark:text-ui-faint'
    }`

  return (
    <section className="mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-2">
          <h2 className="text-lg font-semibold text-gray-950 dark:text-ui-text">
            {zh('精选', 'Featured')}
          </h2>
          <span className="text-xs text-gray-500 dark:text-ui-faint">
            {zh(`${filtered.length} 个时刻`, `${filtered.length} moments`)}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={shuffleItems}
            className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition ${
              groupRandomOrder
                ? 'bg-blue-600 text-white shadow-sm shadow-blue-500/25'
                : 'border border-gray-200 bg-white text-gray-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600 dark:border-ui-border dark:bg-ui-surface dark:text-ui-secondary dark:hover:text-blue-300'
            }`}
          >
            <ShuffleRoundedIcon sx={{ fontSize: 15 }} />
            {zh('随机', 'Shuffle')}
          </button>
          <button
            type="button"
            onClick={restoreDefaultOrder}
            className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition ${
              !groupRandomOrder
                ? 'bg-blue-600 text-white shadow-sm shadow-blue-500/25'
                : 'border border-gray-200 bg-white text-gray-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600 dark:border-ui-border dark:bg-ui-surface dark:text-ui-secondary dark:hover:text-blue-300'
            }`}
          >
            <FormatListBulletedRoundedIcon sx={{ fontSize: 15 }} />
            {zh('恢复默认顺序', 'Default order')}
          </button>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-gray-200/80 bg-gray-50/70 px-2.5 py-2 dark:border-ui-border dark:bg-ui-surface/60">
        <button
          type="button"
          onClick={() => setActiveGroup('all')}
          className={chipClass(activeGroup === 'all')}
        >
          <span>{zh('全部', 'All')}</span>
          <span className={countClass(activeGroup === 'all')}>{groupCounts.all}</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveGroup('ungrouped')}
          className={chipClass(activeGroup === 'ungrouped')}
        >
          <span>{zh('未分组', 'Ungrouped')}</span>
          <span className={countClass(activeGroup === 'ungrouped')}>{groupCounts.ungrouped}</span>
        </button>
        {orderedGroups.map((group) =>
          editingId === group.id ? (
            <input
              key={group.id}
              autoFocus
              value={editName}
              onChange={(event) => setEditName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') renameGroup(group.id)
                if (event.key === 'Escape') setEditingId(null)
              }}
              onBlur={() => renameGroup(group.id)}
              className="h-7 w-28 rounded-full border border-blue-400 bg-white px-3 text-xs outline-none ring-2 ring-blue-500/15 dark:bg-ui-surface"
            />
          ) : (
            <div key={group.id} className="group/grp relative inline-flex items-center">
              <button
                type="button"
                onClick={() => setActiveGroup(group.id)}
                className={`${chipClass(activeGroup === group.id)} pr-7`}
              >
                <span className="max-w-[9rem] truncate">{group.name}</span>
                <span
                  className={`${countClass(activeGroup === group.id)} group-hover/grp:opacity-0`}
                >
                  {groupCounts[group.id] || 0}
                </span>
              </button>
              <div className="pointer-events-none absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-0.5 opacity-0 transition-opacity duration-200 group-hover/grp:pointer-events-auto group-hover/grp:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100">
                <Tooltip title={zh('重命名分组', 'Rename group')}>
                  <button
                    type="button"
                    aria-label={zh('重命名分组', 'Rename group')}
                    onClick={() => {
                      setEditingId(group.id)
                      setEditName(group.name)
                    }}
                    className={`flex h-5 w-5 items-center justify-center rounded-full transition ${
                      activeGroup === group.id
                        ? 'text-white/90 hover:bg-white/20 hover:text-white'
                        : 'text-gray-400 hover:bg-blue-100 hover:text-blue-600 dark:hover:bg-blue-950 dark:hover:text-blue-300'
                    }`}
                  >
                    <EditOutlinedIcon sx={{ fontSize: 12 }} />
                  </button>
                </Tooltip>
                <Tooltip title={zh('删除分组', 'Delete group')}>
                  <button
                    type="button"
                    aria-label={zh('删除分组', 'Delete group')}
                    onClick={() => deleteGroup(group.id)}
                    className={`flex h-5 w-5 items-center justify-center rounded-full transition ${
                      activeGroup === group.id
                        ? 'text-white/90 hover:bg-red-400/30 hover:text-white'
                        : 'text-gray-400 hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-950 dark:hover:text-red-300'
                    }`}
                  >
                    <CloseRoundedIcon sx={{ fontSize: 12 }} />
                  </button>
                </Tooltip>
              </div>
            </div>
          )
        )}
        {creating ? (
          <input
            ref={createInputRef}
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') createGroup()
              if (event.key === 'Escape') {
                setCreating(false)
                setNewName('')
              }
            }}
            onBlur={createGroup}
            placeholder={zh('输入分组名', 'Group name')}
            className="h-7 w-28 rounded-full border border-blue-400 bg-white px-3 text-xs outline-none ring-2 ring-blue-500/15 dark:bg-ui-surface"
          />
        ) : (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="inline-flex h-7 items-center gap-1 rounded-full border border-dashed border-gray-300 px-3 text-xs font-medium text-gray-500 transition hover:border-blue-400 hover:bg-blue-50/60 hover:text-blue-600 dark:border-ui-border dark:text-ui-secondary dark:hover:border-blue-700 dark:hover:bg-blue-950/40 dark:hover:text-blue-300"
          >
            <AddRoundedIcon sx={{ fontSize: 14 }} />
            {zh('新建分组', 'New group')}
          </button>
        )}
      </div>

      {selectedKeys.length > 0 ? (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-blue-200 bg-blue-50/80 px-3 py-2 text-xs text-blue-800 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-200">
          <span className="font-semibold">
            {zh(`已选 ${selectedKeys.length} 个片段`, `${selectedKeys.length} selected`)}
          </span>
          <button
            type="button"
            onClick={() => {
              const filteredKeys = filtered.map(momentKey)
              setSelectedKeys((current) =>
                allFilteredSelected
                  ? current.filter((key) => !filteredKeys.includes(key))
                  : Array.from(new Set([...current, ...filteredKeys]))
              )
            }}
            className="rounded-full border border-blue-300 px-2.5 py-1 transition hover:bg-blue-100 dark:border-blue-700 dark:hover:bg-blue-900/50"
          >
            {allFilteredSelected
              ? zh('取消全选当前', 'Deselect current')
              : zh('全选当前', 'Select current')}
          </button>
          <select
            aria-label={zh('批量修改分组', 'Batch assign group')}
            value=""
            onChange={(event) =>
              batchAssign(event.target.value === '__ungrouped__' ? '' : event.target.value)
            }
            className="h-7 rounded-full border border-blue-300 bg-white px-2.5 text-xs font-medium text-blue-700 outline-none dark:border-blue-700 dark:bg-ui-surface dark:text-blue-200"
          >
            <option value="">{zh('批量设为分组…', 'Move to group...')}</option>
            <option value="__ungrouped__">{zh('未分组', 'Ungrouped')}</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setSelectedKeys([])}
            className="ml-auto rounded-full px-2 py-1 text-blue-600 hover:bg-blue-100 dark:text-blue-300 dark:hover:bg-blue-900/50"
          >
            {zh('清空选择', 'Clear')}
          </button>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="mb-4 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}

      {loading ? (
        <div className="py-12 text-center text-sm text-gray-500 dark:text-ui-faint">
          {zh('正在加载精选时刻…', 'Loading featured moments...')}
        </div>
      ) : displayItems.length === 0 ? (
        <div className="py-12 text-center text-sm text-gray-500 dark:text-ui-faint">
          {zh('暂无视频截图时刻', 'No screenshot moments yet')}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {displayItems.map((item) => {
            const key = momentKey(item)
            const title = item.zh_title || item.title || item.code
            const groupId = assignments[key] || ''
            const selected = selectedKeys.includes(key)
            return (
              <div
                key={key}
                className={`group overflow-hidden rounded-md border transition ${
                  selected
                    ? 'border-blue-500 ring-2 ring-blue-500/30 dark:border-blue-400'
                    : 'border-gray-200 dark:border-ui-border'
                } bg-white dark:bg-ui-surface`}
              >
                <div
                  className="relative aspect-video cursor-pointer overflow-hidden bg-gray-100 dark:bg-ui-muted"
                  role="button"
                  tabIndex={0}
                  onClick={() => play(item)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      play(item)
                    }
                  }}
                  aria-label={zh(
                    `从 ${item.code} 的 ${item.timestamp} 播放`,
                    `Play ${item.code} from ${item.timestamp}`
                  )}
                >
                  <img
                    src={item.screenshot_url}
                    alt={zh(`${item.code} ${item.timestamp} 截图`, `${item.code} ${item.timestamp} screenshot`)}
                    className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                    loading="lazy"
                  />
                  <button
                    type="button"
                    aria-label={zh('选择此片段', 'Select this moment')}
                    aria-pressed={selected}
                    onClick={(event) => {
                      event.stopPropagation()
                      toggleSelect(key)
                    }}
                    className={`absolute left-1.5 top-1.5 z-10 flex h-5 w-5 items-center justify-center rounded border shadow-sm transition ${
                      selected
                        ? 'border-blue-500 bg-blue-600 text-white opacity-100'
                        : 'border-white/80 bg-black/45 text-transparent opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                    } ${selectedKeys.length > 0 ? 'opacity-100' : ''}`}
                  >
                    <CheckRoundedIcon sx={{ fontSize: 13 }} />
                  </button>
                  <span className="absolute bottom-1.5 right-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-white">
                    {item.timestamp}
                  </span>
                  <div className="absolute inset-0 flex items-center justify-center bg-black/20 opacity-0 transition-opacity group-hover:opacity-100">
                    <Tooltip title={zh('从此处播放', 'Play from here')}>
                      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-gray-900 shadow">
                        <PlayArrowRoundedIcon fontSize="small" />
                      </span>
                    </Tooltip>
                  </div>
                </div>
                <div className="px-2 py-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <JavHoverCard
                      javId={item.jav_id}
                      code={item.code}
                      onOpenItem={onOpenItem}
                      onOpenIdol={onOpenIdol}
                      onOpenStudio={onOpenStudio}
                      onOpenSeries={onOpenSeries}
                      onOpenTag={onOpenTag}
                      cardActions={cardActions}
                      followCursor
                      zIndex={2200}
                      className="featured-moment-code relative block truncate text-xs font-semibold text-gray-900 dark:text-ui-text"
                    >
                      {item.code}
                    </JavHoverCard>
                    <select
                      aria-label={zh('选择分组', 'Assign group')}
                      value={groupId}
                      onChange={(event) => assign(key, event.target.value)}
                      onClick={(event) => event.stopPropagation()}
                      className={`max-w-[5.5rem] shrink-0 rounded border px-1 py-0.5 text-[10px] outline-none ${
                        groupId
                          ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-300'
                          : 'border-gray-200 bg-gray-50 text-gray-400 dark:border-ui-border dark:bg-ui-muted dark:text-ui-faint'
                      }`}
                    >
                      <option value="">{zh('分组', 'Group')}</option>
                      {groups.map((group) => (
                        <option key={group.id} value={group.id}>
                          {group.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div
                    className="truncate text-[11px] text-gray-500 dark:text-ui-faint"
                    title={title}
                  >
                    {title}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
