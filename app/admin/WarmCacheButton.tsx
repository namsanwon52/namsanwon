'use client'
import { useRef, useState } from 'react'

type Progress = { checked: number; added: number; failed: number }

// 글 상세를 모두 캐시에 넣는다. 이후 검색엔진이 옛 글을 열어도 DB가 깨지 않는다.
export default function WarmCacheButton({ total }: { total: number }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'stopped' | 'error'>('idle')
  const [progress, setProgress] = useState<Progress>({ checked: 0, added: 0, failed: 0 })
  const stop = useRef(false)

  async function run() {
    if (!confirm('모든 게시글을 미리 캐시에 넣습니다.\n끝날 때까지 이 화면을 닫지 말고, 그동안 글을 수정하지 마세요.\n시작할까요?')) return
    stop.current = false
    setState('busy')
    const p: Progress = { checked: 0, added: 0, failed: 0 }
    setProgress({ ...p })
    try {
      for (let afterId = 0; ; ) {
        if (stop.current) return setState('stopped')
        const res = await fetch('/api/admin/cache/warm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ afterId }),
        })
        if (!res.ok) throw new Error(String(res.status))
        const r = await res.json()
        p.checked += r.count
        p.added += r.added
        p.failed += r.failed
        setProgress({ ...p })
        if (r.done) return setState('done')
        afterId = r.lastId
      }
    } catch {
      setState('error')
    }
  }

  const label = { idle: '', busy: '진행 중', done: '완료', stopped: '중지됨', error: '오류로 중단됨 (다시 누르면 이미 넣은 글은 건너뜁니다)' }[state]
  const n = (v: number) => v.toLocaleString('ko-KR')

  return (
    <div className="flex items-center gap-3">
      {state !== 'idle' && (
        <span className={`text-sm ${state === 'error' ? 'text-red-500' : 'text-[#456805]'}`} role="status">
          {label} · {n(progress.checked)}/{n(total)}건 확인, {n(progress.added)}건 추가
          {progress.failed > 0 && `, ${n(progress.failed)}건 실패`}
        </span>
      )}
      <button
        type="button"
        onClick={state === 'busy' ? () => { stop.current = true } : run}
        className="px-4 py-2 text-sm border border-gray-300 rounded-lg bg-white hover:bg-gray-50"
      >
        {state === 'busy' ? '중지' : '옛 글 미리 캐시'}
      </button>
    </div>
  )
}
