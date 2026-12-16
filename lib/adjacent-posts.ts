import { prisma } from '@/lib/prisma'

type PostPos = { id: number; code: string; createdAt: Date }

/**
 * 같은 게시판에서 바로 앞(이전 = 더 오래된)·뒤(다음 = 더 최근) 글.
 * 글 상세 화면의 이전/다음 링크와, 글을 등록·수정·삭제할 때 이웃 글 캐시를 비우는 데 함께 쓴다.
 */
export function findAdjacentPosts({ id, code, createdAt }: PostPos) {
  return Promise.all([
    prisma.post.findFirst({
      where: { code, createdAt: { lt: createdAt }, id: { not: id } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, title: true },
    }),
    prisma.post.findFirst({
      where: { code, createdAt: { gt: createdAt }, id: { not: id } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, title: true },
    }),
  ])
}

/** 이웃 글 id 두 개 (없으면 null). 이웃 글 화면의 이전/다음 링크·제목이 바뀌므로 그 캐시를 비울 때 쓴다. */
export async function adjacentIds(post: PostPos): Promise<(number | null)[]> {
  const [prev, next] = await findAdjacentPosts(post)
  return [prev?.id ?? null, next?.id ?? null]
}
