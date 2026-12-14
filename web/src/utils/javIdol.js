import { zh } from '@/utils/i18n'

export function getIdolDisplayName(item, preferChineseName = false) {
  return getIdolDisplayNames(item, preferChineseName).primaryName
}

export function getIdolDisplayNames(item, preferChineseName = false) {
  return buildDisplayNames({
    name: preferredBaseName(item?.name),
    chineseName: item?.chinese_name || '',
    preferChineseName,
  })
}

// 展示名默认用「名称」字段——用户手动改主名后必须立刻看到改过的名字。
// 女优表现在只剩这一个名称，日文原名就存在这里，没有单独的日文名列可以回退。
function preferredBaseName(name) {
  return String(name || '').trim()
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
