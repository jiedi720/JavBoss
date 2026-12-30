import { apiFetch, apiError } from '@/api/client'

export function collectionCoverUrl(kind, id, version = 0) {
  const segment = kind === 'series' ? 'series' : `${kind}s`
  return `/jav/${segment}/${id}/cover?v=${version || 0}`
}

export async function uploadCollectionCover(kind, id, file) {
  const segment = kind === 'series' ? 'series' : `${kind}s`
  const form = new FormData()
  form.append('file', file)
  const res = await apiFetch(`/jav/${segment}/${id}/cover/upload`, {
    method: 'PUT',
    body: form,
  })
  if (!res.ok) throw await apiError(res)
  return res.json()
}

export async function deleteCollectionCover(kind, id) {
  const segment = kind === 'series' ? 'series' : `${kind}s`
  const res = await apiFetch(`/jav/${segment}/${id}/cover`, { method: 'DELETE' })
  if (!res.ok) throw await apiError(res)
}
