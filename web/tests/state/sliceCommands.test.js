import assert from 'node:assert/strict'
import test from 'node:test'
import { createStore } from 'zustand/vanilla'
import { loadModules } from '../helpers/modules.js'

// store.js builds slices with ({ set, get, lists }). A slice that is handed no
// `get` throws only when a user clicks (TypeError inside the handler), so the
// whole control looks dead while the build and the page stay clean.
test('catalog and navigation slice commands reach the store', async (t) => {
  const [{ createAppState }] = await loadModules(t, ['store.js'])
  const store = createStore(createAppState)
  const state = () => store.getState()

  state().updateQuery({ viewMode: 'jav', javTab: 'idol' })
  state().setIdolTempSort('work', 'female')
  assert.equal(state().idolTempSort, 'work', 'idol temp sort must land in the query')

  state().setIdolTempSort('height_desc', 'male')
  assert.equal(state().idolTempSort, 'height_desc', 'male list keeps its own order')

  state().setJavTab('list')
  assert.equal(state().javTab, 'list', 'setJavTab writes through the navigation layer')
  assert.equal(state().idolTempSort, '', 'switching tabs clears the temp order')
})
