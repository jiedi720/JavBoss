import { zh } from '@/utils/i18n'

export function getIdolDisplayName(item, preferChineseName = false) {
  return getIdolDisplayNames(item, preferChineseName).primaryName
}

export function getIdolDisplayNames(item, preferChineseName = false) {
  return buildDisplayNames({
    name: preferredBaseName(item?.name, item?.japanese_name),
    chineseName: item?.chinese_name || '',
    preferChineseName,
  })
}

// 展示名默认用「名称」字段——用户手动改主名后必须立刻看到改过的名字。
// 只有两种情况才退回日文名：
//   1. 名称是纯 ASCII（存的是罗马音，日文名才是真正的名字）；
//   2. 名称是「めぐり（藤浦めぐ）」这种带括号的组合写法，日文名更干净。
function preferredBaseName(name, japaneseName) {
  const base = String(name || '').trim()
  const japanese = String(japaneseName || '').trim()
  if (!base) return japanese
  if (!japanese || isAsciiOnly(japanese)) return base
  if (isAsciiOnly(base)) return japanese
  if (/[（(]/.test(base)) return japanese
  return base
}

function isAsciiOnly(value) {
  return /^[\p{ASCII}]*$/u.test(String(value || ''))
}

// Primary line is the Japanese name, the small grey line under it is the
// Chinese name only. When there is no Chinese name the secondary line stays
// empty on purpose instead of repeating the stored name.
function buildDisplayNames({ name, chineseName, preferChineseName }) {
  const chinese = String(chineseName || '').trim()
  if (preferChineseName && chinese) {
    return {
      primaryName: chinese,
      secondaryName: joinUniqueDisplayParts([name], [chinese]),
    }
  }

  const primaryName = firstNonEmpty(name, chinese, zh('未知女优', 'Unknown idol'))
  return {
    primaryName,
    secondaryName: joinUniqueDisplayParts([chinese], [primaryName]),
  }
}

function firstNonEmpty(...values) {
  for (const value of values) {
    const trimmed = String(value || '').trim()
    if (trimmed) return trimmed
  }
  return ''
}

function joinUniqueDisplayParts(values, exclude = []) {
  const excluded = new Set(exclude.map((value) => String(value || '').trim()).filter(Boolean))
  const seen = new Set()
  const parts = []
  for (const value of values) {
    const trimmed = String(value || '').trim()
    if (!trimmed || excluded.has(trimmed) || seen.has(trimmed)) {
      continue
    }
    seen.add(trimmed)
    parts.push(trimmed)
  }
  return parts.join(' · ')
}
