import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { invalidateCache, boardTag } from '@/lib/cache'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { hashPassword, verifyPassword } from '@/lib/hash'
import { canViewBoard } from '@/lib/boardAccess'

// 게시글 댓글 목록
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: idStr } = await params
  const postId = Number(idStr)
  if (isNaN(postId)) return NextResponse.json({ error: '잘못된 ID' }, { status: 400 })

  // 비밀글 댓글(관리자 답변 등)은 관리자이거나 글 비밀번호를 확인한 경우에만 보여준다
  const post = await prisma.post.findUnique({ where: { id: postId }, select: { code: true, isSecret: true, password: true } })
  if (!post) return NextResponse.json({ error: '없는 게시글' }, { status: 404 })
  if (!(await canViewBoard(post.code))) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 })
  if (post.isSecret && !(await getServerSession(authOptions))) {
    const raw = req.headers.get('x-post-password')
    let pw = ''
    try {
      pw = raw ? decodeURIComponent(raw) : ''
    } catch {}
    if (!pw || !post.password || !(await verifyPassword(pw, post.password))) {
      return NextResponse.json({ error: '비밀글입니다.' }, { status: 403 })
    }
  }

  const comments = await prisma.comment.findMany({
    where: { postId },
    orderBy: { createdAt: 'asc' },
    select: { id: true, author: true, content: true, isAdmin: true, createdAt: true, password: true },
  })
  // 비밀번호 노출 방지 — 존재 여부만
  return NextResponse.json(
    comments.map((c) => ({
      id: c.id,
      author: c.author,
      content: c.content,
      isAdmin: c.isAdmin,
      createdAt: c.createdAt,
      hasPassword: !!c.password,
    })),
  )
}

// 댓글 작성
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: idStr } = await params
  const postId = Number(idStr)
  if (isNaN(postId)) return NextResponse.json({ error: '잘못된 ID' }, { status: 400 })

  const { author, password, content } = await req.json()
  if (!content?.trim()) return NextResponse.json({ error: '내용을 입력하세요.' }, { status: 400 })

  const post = await prisma.post.findUnique({ where: { id: postId }, select: { code: true } })
  if (!post) return NextResponse.json({ error: '없는 게시글' }, { status: 404 })

  const session = await getServerSession(authOptions)
  // 비관리자는 비밀번호 필수 (수정/삭제 본인확인용)
  if (!session && !password) {
    return NextResponse.json({ error: '비밀번호를 입력하세요.' }, { status: 400 })
  }

  const comment = await prisma.comment.create({
    data: {
      postId,
      author: session ? '관리자' : author?.trim() || '익명',
      password: session ? null : await hashPassword(password),
      content: content.trim(),
      isAdmin: !!session,
    },
    select: { id: true, author: true, content: true, isAdmin: true, createdAt: true },
  })
  invalidateCache(boardTag(post.code)) // 목록의 답변 표시
  return NextResponse.json({ ...comment, hasPassword: !session }, { status: 201 })
}
