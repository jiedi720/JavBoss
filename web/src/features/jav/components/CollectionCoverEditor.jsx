import { useRef, useState } from 'react'
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined'
import RestartAltRoundedIcon from '@mui/icons-material/RestartAltRounded'
import { Tooltip } from '@mui/material'
import {
  collectionCoverUrl,
  deleteCollectionCover,
  uploadCollectionCover,
} from '@/features/jav/collectionCover'
import { getErrorMessage } from '@/utils/errors'
import { zh } from '@/utils/i18n'

export default function CollectionCoverEditor({
  kind,
  id,
  sampleCode,
  name,
  aspectClass = 'aspect-[800/538]',
}) {
  const [version, setVersion] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef(null)
  const numericId = Number(id)
  const available = Number.isFinite(numericId) && numericId > 0
  const sampleCover = sampleCode ? `/jav/${encodeURIComponent(sampleCode)}/cover` : null
  const cover = version ? collectionCoverUrl(kind, numericId, version) : sampleCover

  const stop = (event) => {
    event.preventDefault()
    event.stopPropagation()
  }

  const handleUpload = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !available || busy) return
    setBusy(true)
    setError('')
    try {
      const result = await uploadCollectionCover(kind, numericId, file)
      setVersion(result?.version || Date.now())
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const handleReset = async (event) => {
    stop(event)
    if (!available || busy) return
    setBusy(true)
    setError('')
    try {
      await deleteCollectionCover(kind, numericId)
      setVersion(0)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className={`relative w-full overflow-hidden bg-gray-100 dark:bg-ui-muted ${aspectClass}`}
      onClick={stop}
    >
      {cover ? (
        <img
          data-jb-cover=""
          src={cover}
          alt={name}
          className="h-full w-full object-cover transition duration-200 group-hover:scale-[1.03]"
          loading="lazy"
          onError={() => {
            if (version) setVersion(0)
          }}
        />
      ) : (
        <div className="absolute inset-0 flex h-full w-full items-center justify-center bg-gradient-to-br from-gray-100 to-gray-200 p-4 text-center text-lg font-semibold text-gray-600 dark:from-ui-muted dark:to-ui-hover dark:text-ui-secondary">
          {name}
        </div>
      )}
      {available ? (
        <div className="absolute bottom-2 right-2 z-10 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
          {version ? (
            <Tooltip title={zh('恢复默认封面', 'Reset to default cover')}>
              <button
                type="button"
                disabled={busy}
                onClick={handleReset}
                aria-label={zh('恢复默认封面', 'Reset to default cover')}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white shadow hover:bg-black/85 disabled:opacity-50"
              >
                <RestartAltRoundedIcon sx={{ fontSize: 15 }} />
              </button>
            </Tooltip>
          ) : null}
          <Tooltip title={zh('上传自定义封面', 'Upload custom cover')}>
            <button
              type="button"
              disabled={busy}
              onClick={(event) => {
                stop(event)
                inputRef.current?.click()
              }}
              aria-label={zh('上传自定义封面', 'Upload custom cover')}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white shadow hover:bg-black/85 disabled:opacity-50"
            >
              <PhotoCameraOutlinedIcon sx={{ fontSize: 15 }} />
            </button>
          </Tooltip>
        </div>
      ) : null}
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png"
        className="hidden"
        onChange={handleUpload}
      />
      {error ? (
        <div className="absolute inset-x-0 bottom-0 bg-red-600/90 px-2 py-1 text-[10px] text-white">
          {error}
        </div>
      ) : null}
    </div>
  )
}
