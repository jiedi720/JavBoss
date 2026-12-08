import assert from 'node:assert/strict'
import test from 'node:test'
import {
  SORT_SCOPES,
  clearSortPreference,
  preferredSort,
  readSortPreference,
  writeSortPreference,
} from '../src/utils/sortPreference.js'

test('falls back to the configured default when nothing was picked', () => {
  clearSortPreference(SORT_SCOPES.series)
  assert.equal(readSortPreference(SORT_SCOPES.series), '')
  assert.equal(preferredSort('', SORT_SCOPES.series, 'work'), 'work')
})

test('remembers the picked order and keeps it across empty resets', () => {
  writeSortPreference(SORT_SCOPES.jav, 'recent')
  assert.equal(readSortPreference(SORT_SCOPES.jav), 'recent')
  // Navigation resets pass an empty value; the remembered pick must survive.
  assert.equal(preferredSort('', SORT_SCOPES.jav, 'default'), 'recent')
  // An in-session pick still wins over the remembered one.
  assert.equal(preferredSort('height', SORT_SCOPES.jav, 'default'), 'height')
})

test('clearing forgets the remembered order', () => {
  writeSortPreference(SORT_SCOPES.jav, 'recent')
  clearSortPreference(SORT_SCOPES.jav)
  assert.equal(readSortPreference(SORT_SCOPES.jav), '')
  assert.equal(preferredSort('', SORT_SCOPES.jav, 'default'), 'default')
})

test('scopes are independent', () => {
  writeSortPreference(SORT_SCOPES.idol, 'bust')
  assert.equal(preferredSort('', SORT_SCOPES.idol, 'work'), 'bust')
  assert.equal(preferredSort('', SORT_SCOPES.studio, 'work'), 'work')
})
