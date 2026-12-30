export const EXTERNAL_LINK_GROUPS = ['censored', 'uncensored']
export const MAX_CUSTOM_SITES = 20
export const MAX_ICON_BYTES = 256 * 1024
export const MAX_LINK_CONFIG_BYTES = 512 * 1024
export const DEFAULT_SITE_ICON = '/ico/external-link.svg'

const sites = {
  javlibrary: {
    name: 'JavLibrary',
    origin: 'https://www.javlibrary.com',
    path: '/cn/vl_searchbyid.php?keyword={code}',
    icon: '/ico/javlibrary.ico',
  },
  javbus: {
    name: 'JavBus',
    origin: 'https://www.javbus.com',
    path: '/{code}',
    icon: '/ico/javbus.ico',
  },
  javdb: {
    name: 'JavDB',
    origin: 'https://javdb.com',
    path: '/search?q={code}&f=all',
    icon: '/ico/javdb.png',
  },
  javmenu: {
    name: 'JavMenu',
    origin: 'https://javmenu.com',
    path: '/{code}',
    icon: '/ico/javmenu.png',
  },
  missav: { name: 'MissAV', origin: 'https://missav.ws', path: '/{code}', icon: '/ico/missav.ico' },
  avsox: { name: 'AVSOX', origin: 'https://avsox.shop', path: '', icon: '/ico/avsox.ico' },
  // 本站自己加的外链：dmm/mgstage 走后端跳转，其余按番号拼地址。
  avbase: {
    name: 'AVBase',
    origin: 'https://www.avbase.net',
    path: '/works/{code}',
    icon: '/ico/avbase.png',
  },
  njavtv: {
    name: 'nJavTV',
    preview: 'https://njavtv.com/ja/{code}',
    icon: '/ico/njavtv.png',
    build: (code) => `https://njavtv.com/ja/${encodeURIComponent(String(code).toLowerCase())}`,
  },
  avwiki: {
    name: 'AV Wiki',
    preview: 'https://av-wiki.net/{code}/',
    icon: '/ico/avwiki.png',
    build: (code) => `https://av-wiki.net/${encodeURIComponent(String(code).toLowerCase())}/`,
  },
  dmm: {
    name: 'DMM',
    preview: 'https://www.dmm.co.jp/（经本站跳转）',
    icon: '/ico/dmm.ico',
    build: (code) => `/jav/dmm-redirect?code=${encodeURIComponent(code)}`,
  },
  mgstage: {
    name: 'MGStage',
    preview: 'https://www.mgstage.com/（经本站跳转）',
    icon: '/ico/mgstage.ico',
    build: (code) => `/jav/mgstage-redirect?code=${encodeURIComponent(code)}`,
  },
  mteam: {
    name: 'M-Team',
    origin: 'https://kp.m-team.cc',
    path: '/browse/adult?keyword={code}',
    icon: '/ico/mteam-mark.svg',
  },
  ltxlib: {
    name: 'ltxlib',
    origin: 'https://ltxlib.dpdns.org',
    path: '/?q={code}',
    icon: '/ico/ltxlib.svg?v=2',
  },
  javranking: {
    name: 'JavRanking',
    origin: 'https://javranking.cc',
    path: '/zh-hans/search/?q={code}',
    icon: '/ico/javranking.png',
  },
  jphoo: {
    name: 'JPHoo',
    origin: 'https://www.jphoo.net',
    path: '/works/{code}',
    icon: '/ico/jphoo.ico',
  },
  machoav: {
    name: 'マッチョAV図鑑',
    origin: 'https://macho-av.net',
    path: '/{code}',
    icon: '/ico/machoav.png',
  },
  avchecker: {
    name: 'AV共演チェッカー',
    preview: 'https://av-checker.com/work/{code}/',
    icon: '/ico/avchecker.svg',
    build: (code) =>
      `https://av-checker.com/work/${encodeURIComponent(String(code).toLowerCase())}/`,
  },
}

export const DEFAULT_LINK_LAYOUT = { rows: 0, cols: 6 }

export function defaultSiteReferences(group) {
  return group === 'uncensored'
    ? ['javbus', 'javdb', 'avsox', 'avbase', 'dmm', 'mgstage', 'njavtv', 'avwiki', 'mteam', 'ltxlib', 'javranking', 'jphoo', 'machoav', 'avchecker']
    : ['javlibrary', 'javbus', 'javdb', 'javmenu', 'avbase', 'missav', 'dmm', 'mgstage', 'njavtv', 'avwiki', 'mteam', 'ltxlib', 'javranking', 'jphoo', 'machoav', 'avchecker']
}

export function externalSiteDetails(site) {
  const builtin = sites[site.builtin]
  return {
    ...site,
    ...(builtin || {}),
    key: site.id,
    icon: builtin?.icon || site.icon || DEFAULT_SITE_ICON,
  }
}

export function defaultExternalLinks() {
  return {
    version: 2,
    layout: { ...DEFAULT_LINK_LAYOUT },
    sites: Object.keys(sites).map((id) => ({ id, builtin: id, mirror: '' })),
    groups: Object.fromEntries(
      EXTERNAL_LINK_GROUPS.map((group) => [group, defaultSiteReferences(group)])
    ),
  }
}

export function parseExternalLinks(raw) {
  let value = raw
  try {
    if (typeof raw === 'string') value = JSON.parse(raw)
  } catch {
    value = null
  }
  const config = defaultExternalLinks()
  if (value?.version === 2 && Array.isArray(value.sites)) {
    // 老配置里没有后来新增的内置站点：补进来，保证设置面板能显示、能排序。
    const saved = value.sites.map((site) => ({ ...site }))
    const known = new Set(saved.map((site) => site.builtin).filter(Boolean))
    for (const id of Object.keys(sites)) {
      if (!known.has(id)) saved.push({ id, builtin: id, mirror: '' })
    }
    // 以前手动加过的站点若已经变成内置站点，直接把引用换到内置 id 上，
    // 免得同一家站出现两条。
    const builtinByName = new Map(
      Object.entries(sites).map(([id, site]) => [String(site.name).trim().toLowerCase(), id])
    )
    // 老配置里后来新增的内置站点：默认补到该分组末尾，不动用户已有排序或隐藏项。
    const newlyAddedBuiltins = ['avchecker']
    const remap = new Map()
    for (const site of saved) {
      if (site.builtin) continue
      const target = builtinByName.get(String(site.name || '').trim().toLowerCase())
      if (target) remap.set(site.id, target)
    }
    const sitesOut = remap.size ? saved.filter((site) => !remap.has(site.id)) : saved
    const layout = {
      rows: Math.max(0, Math.min(10, Number(value.layout?.rows) || 0)),
      cols: Math.max(1, Math.min(12, Number(value.layout?.cols) || DEFAULT_LINK_LAYOUT.cols)),
    }
    return {
      version: 2,
      layout,
      sites: sitesOut,
      groups: Object.fromEntries(
        EXTERNAL_LINK_GROUPS.map((group) => {
          const refs = Array.isArray(value.groups?.[group])
            ? [...value.groups[group]]
            : defaultSiteReferences(group)
          const mapped = refs.map((ref) => remap.get(ref) || ref)
          for (const id of newlyAddedBuiltins) {
            if (!mapped.includes(id) && defaultSiteReferences(group).includes(id)) mapped.push(id)
          }
          // 空字符串是「换行/留白」：保留它的位置，去掉重复的真实站点 id。
          const seenIds = new Set()
          return [
            group,
            mapped.filter((ref) => {
              if (ref === '') return true
              if (seenIds.has(ref)) return false
              seenIds.add(ref)
              return true
            }),
          ]
        })
      ),
    }
  }
  if (value?.version !== 1) return config

  // Preserve earlier category-specific mirrors as separate catalog entries only
  // when they differ. Identical definitions become shared references.
  const assigned = new Set()
  for (const group of EXTERNAL_LINK_GROUPS) {
    config.groups[group] = defaultSiteReferences(group).map((key) => {
      const mirror = String(value[group]?.mirrors?.[key] || '')
        .trim()
        .replace(/\/$/, '')
      const site = config.sites.find((site) => site.id === key)
      if (!assigned.has(key)) {
        site.mirror = mirror
        assigned.add(key)
      } else if (site.mirror !== mirror) {
        const id = `${key}-${group}`
        config.sites.push({ id, builtin: key, mirror })
        return id
      }
      return key
    })
    for (const old of Array.isArray(value[group]?.custom) ? value[group].custom : []) {
      let site = config.sites.find(
        (site) =>
          !site.builtin &&
          site.name === old.name &&
          site.template === old.template &&
          site.icon === old.icon
      )
      if (!site) {
        site = { ...old, id: `legacy-${config.sites.length}` }
        config.sites.push(site)
      }
      config.groups[group].push(site.id)
    }
  }
  return config
}

export function removeExternalSite(config, id) {
  return {
    ...config,
    sites: config.sites.filter((site) => site.id !== id),
    groups: Object.fromEntries(
      EXTERNAL_LINK_GROUPS.map((group) => [
        group,
        config.groups[group].filter((reference) => reference !== id),
      ])
    ),
  }
}

export function normalizeMirror(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  const url = new URL(text)
  if (
    !/^https?:$/.test(url.protocol) ||
    !url.hostname ||
    url.username ||
    url.password ||
    (url.pathname !== '/' && url.pathname !== '') ||
    url.search ||
    url.hash ||
    /[\\\s?#{}]/.test(text) ||
    !/^https?:\/\//.test(text)
  ) {
    throw new Error('Invalid mirror origin')
  }
  return url.origin
}

export function expandLinkTemplate(template, code) {
  const text = String(template || '').trim()
  if (
    !text.includes('{code}') ||
    /[{}]/.test(text.replaceAll('{code}', '')) ||
    /[\\\s]/.test(text) ||
    !/^https?:\/\//.test(text)
  )
    return ''
  try {
    // Keep the destination fixed; placeholders belong in the path/query/fragment.
    const check = new URL(text)
    if (
      !/^https?:$/.test(check.protocol) ||
      !check.hostname ||
      check.username ||
      check.password ||
      /[{}]/.test(check.host)
    )
      return ''
    return text.replaceAll('{code}', encodeURIComponent(String(code || '').trim()))
  } catch {
    return ''
  }
}

let cachedRaw
let cachedConfig

export function buildExternalLinks(raw, item) {
  const code = String(item?.code || '').trim()
  if (!code) return []
  const group = item?.is_uncensored === true ? 'uncensored' : 'censored'
  // Icons live in this JSON value. Parse it once across all cards, rather than
  // decoding the same uploaded images again for every card and hover update.
  if (!cachedConfig || cachedRaw !== raw || typeof raw === 'object') {
    cachedRaw = raw
    cachedConfig = parseExternalLinks(raw)
  }
  const catalog = new Map(cachedConfig.sites.map((site) => [site.id, site]))
  const list = cachedConfig.groups[group].flatMap((id, index) => {
    // 空位：保留它在列表里的位置，卡片上留一个同尺寸的空档。
    if (id === '') return [{ hole: true, key: `hole-${index}` }]
    const entry = catalog.get(id)
    if (!entry) return []
    const site = externalSiteDetails(entry)
    if (!site.builtin) {
      const href = expandLinkTemplate(site.template, code)
      return href ? [{ ...site, href }] : []
    }
    if (!sites[site.builtin]) return []
    if (sites[site.builtin].build) {
      const href = sites[site.builtin].build(code)
      return href ? [{ ...site, href }] : []
    }
    let mirror = ''
    try {
      mirror = normalizeMirror(site.mirror)
    } catch {
      /* Use the default. */
    }
    return [
      {
        ...site,
        href:
          site.builtin === 'avsox'
            ? mirror
              ? expandLinkTemplate(`${mirror}/cn/search/{code}`, code)
              : `/jav/avsox-redirect?code=${encodeURIComponent(code)}`
            : expandLinkTemplate(`${mirror || site.origin}${site.path}`, code),
      },
    ]
  })
  list.layout = cachedConfig.layout || { ...DEFAULT_LINK_LAYOUT }
  return list
}

export async function readSiteIcon(file) {
  const type = file?.type || (/\.svg$/i.test(file?.name || '') ? 'image/svg+xml' : '')
  if (
    !file ||
    !file.size ||
    file.size > MAX_ICON_BYTES ||
    !/^image\/(png|jpeg|gif|webp|x-icon|vnd.microsoft.icon|svg\+xml)$/.test(type)
  ) {
    throw new Error('icon-format')
  }
  if (type === 'image/svg+xml') {
    const document = new DOMParser().parseFromString(await file.text(), type)
    if (
      document.querySelector('parsererror') ||
      document.documentElement.localName !== 'svg' ||
      document.documentElement.namespaceURI !== 'http://www.w3.org/2000/svg'
    ) {
      throw new Error('icon-format')
    }
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('icon-read'))
    reader.onload = () => resolve(reader.result)
    // Keep SVG in an image context; never insert uploaded markup into the page.
    reader.readAsDataURL(file.type ? file : file.slice(0, file.size, type))
  })
}
