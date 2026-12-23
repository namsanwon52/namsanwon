import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { invalidatePost } from '@/lib/cache'
import { adjacentIds } from '@/lib/adjacent-posts'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { toFileRows } from '@/lib/post-files'
import { canViewBoard } from '@/lib/boardAccess'
import { isBotUserAgent } from '@/lib/bot'
import { countView } from '@/lib/view-counter'

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: idStr } = await params
  const id = Number(idStr)
  if (isNaN(id)) return NextResponse.json({ error: '잘못된 ID' }, { status: 400 })

  const post = await prisma.post.findUnique({
    where: { id },
    include: { files: true },
  })
  if (!post) return NextResponse.json({ error: '없는 게시글' }, { status: 404 })
  if (!(await canViewBoard(post.code))) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 })

  // 조회수 증가 (await 생략으로 응답 속도 최적화, 검색엔진·크롤러 요청은 세지 않는다)
  if (!isBotUserAgent(req.headers.get('user-agent'))) {
    countView(id) // 메모리에 모았다가 몰아서 반영 (lib/view-counter.ts)
  }

  // 비밀글은 관리자가 아니면 본문/첨부를 숨긴다 (비밀번호 확인은 verify 경유)
  const session = await getServerSession(authOptions)
  // 비밀번호 해시는 어떤 경우에도 응답에 포함하지 않는다
  const { password, ...rest } = post
  const safe = { ...rest, hasPassword: !!password }
  if (post.isSecret && !session) {
    return NextResponse.json({ ...safe, content: '', files: [], locked: true })
  }

  return NextResponse.json(safe)
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: '권한 없음' }, { status: 401 })

  const { id: idStr } = await params
  const id = Number(idStr)
  if (isNaN(id)) return NextResponse.json({ error: '잘못된 ID' }, { status: 400 })

  const body = await req.json()
  const { title, content, author, files } = body

  // files가 오면 첨부 목록 전체를 그 내용으로 교체한다 (안 오면 기존 첨부 유지)
  const post = await prisma.post.update({
    where: { id },
    data: {
      title,
      content,
      author,
      updatedAt: new Date(),
      ...(files !== undefined && { files: { deleteMany: {}, create: toFileRows(files) } }),
    },
  })

  // 제목이 바뀌면 이웃 글 화면의 이전/다음 제목도 바뀐다
  invalidatePost(id, post.code, await adjacentIds(post))
  return NextResponse.json(post)
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: idStr } = await params
  const id = Number(idStr)
  if (isNaN(id)) return NextResponse.json({ error: '잘못된 ID' }, { status: 400 })

  const session = await getServerSession(authOptions)
  const post = await prisma.post.findUnique({ where: { id } })
  if (!post) return NextResponse.json({ error: '없는 게시글' }, { status: 404 })
  // 지운 글을 가리키던 이웃 글의 이전/다음 링크를 고치려면 삭제 전에 이웃을 찾아 둔다
  const neighbors = await adjacentIds(post)

  // 관리자 세션이 있으면 바로 삭제
  if (session) {
    await prisma.post.delete({ where: { id } })
    invalidatePost(id, post.code, neighbors)
    return NextResponse.json({ ok: true })
  }

  // 비밀번호로 작성된 게시글은 비밀번호 확인 후 삭제
  if (post.password) {
    let body: { password?: string } = {}
    try {
      body = await req.json()
    } catch {
      return NextResponse.json({ error: '비밀번호 필요' }, { status: 400 })
    }
    if (!body.password) return NextResponse.json({ error: '비밀번호 필요' }, { status: 400 })
    const { verifyPassword } = await import('@/lib/hash')
    const valid = await verifyPassword(body.password, post.password)
    if (!valid) return NextResponse.json({ error: '비밀번호 불일치' }, { status: 403 })
    await prisma.post.delete({ where: { id } })
    invalidatePost(id, post.code, neighbors)
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: '권한 없음' }, { status: 401 })
}
