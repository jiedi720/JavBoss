import assert from 'node:assert/strict'
import test from 'node:test'
import { createStore } from 'zustand/vanilla'
import { loadModules } from '../helpers/modules.js'

// 高潮次数下限（javOrgasmMin ↔ orgasmMin ↔ orgasm_min）是一条很容易断的链：
// 少登记一处，updateQuery 就静默丢参数，界面上选了但请求里没有。
// 这条测试把十处接缝一次钉住，改导航层时它先响。
test('orgasm count filter survives query, URL, pins, presets and bulk selection', async (t) => {
  const [
    { createAppState },
    queryState,
    urlState,
    listQueries,
    javSelection,
    filterPresets,
    pinnedFilters,
    pinnedQuery,
    constants,
  ] = await loadModules(t, [
    'store.js',
    'navigation/queryState.js',
    'utils/urlState.js',
    'query/listQueries.js',
    'utils/javSelection.js',
    'features/jav/filterPresets.js',
    'state/pinnedFilters.js',
    'navigation/pinnedQuery.js',
    'constants/jav.js',
  ])
  const store = createStore(createAppState)
  const state = () => store.getState()
  const urls = []
  state().attachNavigation((navigation) =>
    urls.push(urlState.buildUrlFromState(queryState.navigationRoute(navigation), '/'))
  )
  const lastUrl = () => urls.at(-1) || ''
  state().updateQuery({ viewMode: 'jav', javTab: 'list' })

  // parse 只输出扁平键，非法值一律当「不限」
  assert.equal(urlState.parseUrlState('?view=jav&orgasm_min=4').jav.orgasmMin, 4)
  assert.equal(urlState.parseUrlState('?view=jav').jav.orgasmMin, 0)
  assert.equal(urlState.parseUrlState('?view=jav&orgasm_min=-2').jav.orgasmMin, 0)
  assert.equal(urlState.parseUrlState('?view=jav&orgasm_min=abc').jav.orgasmMin, 0)
  assert.equal(constants.normalizeJavOrgasmMin('7.9'), 7)
  assert.equal(constants.normalizeJavOrgasmMin(''), 0)

  // store 字段进列表请求、批量请求与 URL
  state().updateQuery({ javOrgasmMin: 3 })
  assert.equal(state().javOrgasmMin, 3)
  assert.equal(listQueries.javQuery(state()).orgasmMin, 3)
  assert.equal(javSelection.javBulkQuery(state(), 'recent').orgasmMin, 3)
  assert.equal(queryState.projectQuery(state().navigation).javOrgasmMin, 3)
  assert.match(lastUrl(), /orgasm_min=3/)

  // chip 的取消：写回 0 之后 URL 必须真的少掉这个参数
  state().updateQuery({ javOrgasmMin: 0 })
  assert.equal(state().javOrgasmMin, 0)
  assert.doesNotMatch(lastUrl(), /orgasm_min/)

  // 历史恢复带回次数下限
  state().navigateToRoute({
    view: 'jav',
    jav: { ...urlState.parseUrlState('?view=jav').jav, tab: 'list', orgasmMin: 6 },
    video: urlState.parseUrlState('?view=video').video,
  })
  assert.equal(state().javOrgasmMin, 6)

  // 固定（pin）接缝：snapshotFilter 认得这个 key，固定值重新进入页面时会合回来
  state().updateQuery({ javOrgasmMin: 2 })
  assert.deepEqual(pinnedFilters.snapshotFilter(state(), 'jav-orgasm'), { javOrgasmMin: 2 })
  state().toggleFilterPin('jav-orgasm')
  assert.deepEqual(state().pinnedFilters['jav-list']['jav-orgasm'], { javOrgasmMin: 2 })
  state().updateQuery({ javOrgasmMin: 0 })
  assert.equal(state().javOrgasmMin, 2)
  state().toggleFilterPin('jav-orgasm')
  state().updateQuery({ javOrgasmMin: 0 })
  assert.equal(state().javOrgasmMin, 0)

  // 数值型固定条件不进 TARGET_FIELDS，避免固定值盖掉/输给显式筛选
  assert.deepEqual(
    pinnedQuery.mergePinnedFilters({ orgasmMin: 1 }, { a: { javOrgasmMin: 9 } }),
    { orgasmMin: 1 }
  )

  // 预设快照与条件计数
  assert.equal(filterPresets.normalizePresetQuery({ orgasmMin: 4 }).orgasmMin, 4)
  assert.equal(filterPresets.countPresetConditions({ orgasmMin: 4 }), 1)

  // 排序：后端认 orgasm
  assert.equal(constants.normalizeJavSort('orgasm', ''), 'orgasm')
  assert.ok(constants.findSortOption(constants.JAV_SORT_OPTIONS, 'orgasm'))

  // 重置分支
  state().updateQuery({ javOrgasmMin: 3 })
  state().selectJavIdol(42)
  assert.equal(state().javOrgasmMin, 0)
})
