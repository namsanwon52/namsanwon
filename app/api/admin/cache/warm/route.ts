import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { warmPosts } from '@/lib/post-detail'

export const maxDuration = 60

const BATCH = 200

// 관리자 "옛 글 미리 캐시". 한 번에 BATCH건씩 처리하고, 화면이 lastId로 이어서 호출한다.
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: '권한 없음' }, { status: 401 })
  const body = await req.json().catch(() => ({}))
  const afterId = Number(body?.afterId ?? 0)
  if (!Number.isInteger(afterId) || afterId < 0) return NextResponse.json({ error: '잘못된 요청' }, { status: 400 })
  return NextResponse.json(await warmPosts(afterId, BATCH))
}
