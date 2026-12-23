import { prisma } from '@/lib/prisma'

type PostPos = { id: number; code: string; createdAt: Date }

/**
 * 같은 게시판에서 바로 앞(이전 = 더 오래된)·뒤(다음 = 더 최근) 글.
 * 작성 시각이 같은 글이 많으므로 id로 순서를 고정한다(lib/post-detail.ts의 묶음 조회와 같은 기준).
 */
export function findAdjacentPosts({ id, code, createdAt }: PostPos) {
  return Promise.all([
    prisma.post.findFirst({
      where: { code, createdAt: { lt: createdAt }, id: { not: id } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true, title: true },
    }),
    prisma.post.findFirst({
      where: { code, createdAt: { gt: createdAt }, id: { not: id } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, title: true },
    }),
  ])
}

/**
 * 이 글을 이전/다음 글로 가리킬 수 있는 글 id. 글을 등록·수정·삭제할 때 이 글들의 캐시도 비운다.
 * 바로 앞·뒤 시각에 글이 여러 건이면 모두 이 글을 가리킬 수 있으므로 전부 돌려준다.
 */
export async function adjacentIds({ id, code, createdAt }: PostPos): Promise<number[]> {
  const at = { code, id: { not: id } }
  const [prev, next] = await Promise.all([
    prisma.post.findFirst({ where: { ...at, createdAt: { lt: createdAt } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    prisma.post.findFirst({ where: { ...at, createdAt: { gt: createdAt } }, orderBy: { createdAt: 'asc' }, select: { createdAt: true } }),
  ])
  const times = [prev, next].flatMap((p) => (p ? [p.createdAt] : []))
  if (times.length === 0) return []
  const rows = await prisma.post.findMany({ where: { ...at, createdAt: { in: times } }, select: { id: true } })
  return rows.map((r) => r.id)
}
