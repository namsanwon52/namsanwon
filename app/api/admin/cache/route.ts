import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { invalidateAllCaches } from '@/lib/cache'

// 관리자 "캐시 비우기". 공개 화면 캐시(만료 30일)를 모두 비운다.
// DB를 직접 고친 뒤(데이터 이관 스크립트 등) 화면에 바로 반영되게 할 때 쓴다.
// 비운 직후 첫 방문들은 DB에서 다시 읽으므로 평소에는 누를 필요가 없다.
export async function POST() {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: '권한 없음' }, { status: 401 })
  invalidateAllCaches()
  return NextResponse.json({ ok: true })
}
