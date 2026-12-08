import { forwardRef } from 'react'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import { zh } from '@/utils/i18n'

// 带「清空」按钮的搜索输入框：包一层 relative 容器，有内容时右侧出现 ✕。
// onChange 与普通 input 一样拿 event，清空时传 { target: { value: '' } }。
const SearchInput = forwardRef(function SearchInput(
  { value, onChange, className = 'form-field w-full rounded border border-slate-200 px-3 py-2 text-sm outline-none', ...rest },
  ref
) {
  const hasValue = value !== undefined && value !== null && String(value) !== ''
  return (
    <span className="relative flex w-full min-w-0 items-center">
      <input ref={ref} value={value} onChange={onChange} className={`${className} pr-8`} {...rest} />
      {hasValue ? (
        <button
          type="button"
          aria-label={zh('清空搜索', 'Clear search')}
          onClick={() => onChange?.({ target: { value: '' } })}
          className="absolute right-1.5 flex h-5 w-5 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-200 hover:text-slate-600 dark:hover:bg-ui-hover dark:hover:text-ui-text"
        >
          <CloseRoundedIcon sx={{ fontSize: 14 }} />
        </button>
      ) : null}
    </span>
  )
})

export default SearchInput
