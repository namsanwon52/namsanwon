'use client'
import { useState } from 'react'

// 공개 화면 캐시 비우기. 데이터 이관처럼 관리자 화면을 거치지 않고 DB를 고친 뒤에만 누른다.
export default function ClearCacheButton() {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle')

  async function handleClick() {
    if (!confirm('공개 화면의 캐시를 모두 비웁니다.\n관리자 화면에서 고친 내용은 이미 바로 반영되므로, DB를 직접 고친 경우에만 필요합니다.\n비운 뒤에는 "옛 글 미리 캐시"를 다시 눌러야 DB 사용량이 늘지 않습니다.\n계속할까요?')) return
    setState('busy')
    try {
      const res = await fetch('/api/admin/cache', { method: 'POST' })
      setState(res.ok ? 'done' : 'error')
    } catch {
      setState('error')
    }
  }

  return (
    <div className="flex items-center gap-3">
      {state === 'done' && <span className="text-sm text-[#456805]">캐시를 비웠습니다.</span>}
      {state === 'error' && <span className="text-sm text-red-500">실패했습니다. 다시 로그인 후 시도해 주세요.</span>}
      <button
        type="button"
        onClick={handleClick}
        disabled={state === 'busy'}
        className="px-4 py-2 text-sm border border-gray-300 rounded-lg bg-white hover:bg-gray-50 disabled:opacity-50"
      >
        {state === 'busy' ? '비우는 중...' : '캐시 비우기'}
      </button>
    </div>
  )
}
