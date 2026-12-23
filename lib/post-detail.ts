import { prisma } from '@/lib/prisma'
import { cachedPerPost } from '@/lib/cache'
import { findAdjacentPosts } from '@/lib/adjacent-posts'

// 글 상세 화면에 필요한 조회(본문·첨부·이전/다음 글)를 글마다 캐시 항목 하나로 묶는다.
// 관리자 대시보드의 "옛 글 미리 캐시"(warmPosts)도 같은 항목을 채운다.
//
// ⚠️ 캐시 키가 코드와 무관하게 고정되어 배포 후에도 옛 항목을 그대로 쓴다.
//    아래 PostDetail의 모양(필드)을 바꾸면 CACHE_NAME의 버전을 반드시 올릴 것.
const CACHE_NAME = 'post-page-v1'

type Adjacent = { id: number; title: string } | null

function findPost(id: number) {
  return prisma.post.findUnique({ where: { id }, include: { files: true } })
}

export type PostDetail = { post: Awaited<ReturnType<typeof findPost>>; prev: Adjacent; next: Adjacent }

async function loadPostDetail(id: number): Promise<PostDetail> {
  const post = await findPost(id)
  if (!post) return { post: null, prev: null, next: null }
  const [prev, next] = await findAdjacentPosts(post)
  return { post, prev, next }
}

export function getPostDetail(id: number, load: () => Promise<PostDetail> = () => loadPostDetail(id)) {
  return cachedPerPost(CACHE_NAME, id, load)
}

/** 글 여러 건을 쿼리 3번으로 읽는다. 결과는 loadPostDetail과 같아야 한다. */
export async function loadPostDetails(ids: number[]): Promise<Map<number, PostDetail>> {
  const posts = await prisma.post.findMany({ where: { id: { in: ids } }, include: { files: true } })
  const out = new Map<number, PostDetail>()
  if (posts.length === 0) return out

  // 같은 게시판에서 작성 시각이 바로 앞/뒤인 글. 시각이 같은 글이 많아(구 사이트는 날짜만 있음)
  // 시각별로 묶어 앞 묶음의 가장 큰 id, 뒤 묶음의 가장 작은 id를 고른다(findAdjacentPosts와 같은 기준).
  const codes = [...new Set(posts.map((p) => p.code))]
  const rows = await prisma.$queryRaw<
    { id: number; prevId: number | null; prevTitle: string | null; nextId: number | null; nextTitle: string | null }[]
  >`
    WITH g AS (
      SELECT code, "createdAt",
             lag(max(id)) OVER w AS prev_id,
             lead(min(id)) OVER w AS next_id
      FROM "Post" WHERE code = ANY(${codes})
      GROUP BY code, "createdAt"
      WINDOW w AS (PARTITION BY code ORDER BY "createdAt")
    )
    SELECT p.id, a.id AS "prevId", a.title AS "prevTitle", b.id AS "nextId", b.title AS "nextTitle"
    FROM "Post" p
    JOIN g ON g.code = p.code AND g."createdAt" = p."createdAt"
    LEFT JOIN "Post" a ON a.id = g.prev_id
    LEFT JOIN "Post" b ON b.id = g.next_id
    WHERE p.id = ANY(${ids})`
  const adj = new Map(rows.map((r) => [r.id, r]))

  for (const post of posts) {
    const r = adj.get(post.id)
    if (!r) continue // 두 조회 사이에 지워졌거나 바뀐 글: 캐시하지 않고 다음 방문 때 읽게 둔다
    out.set(post.id, {
      post,
      prev: r.prevId === null ? null : { id: r.prevId, title: r.prevTitle! },
      next: r.nextId === null ? null : { id: r.nextId, title: r.nextTitle! },
    })
  }
  return out
}

const WARM_CONCURRENCY = 20

/**
 * id가 afterId보다 큰 글 limit건을 캐시에 넣는다. 이미 캐시에 있는 글은 건너뛴다.
 * 한 번에 몰아서 하면 이후 크롤러가 옛 글을 열어도 DB가 깨지 않는다.
 */
export async function warmPosts(afterId: number, limit: number) {
  const ids = (
    await prisma.post.findMany({
      where: { id: { gt: afterId } },
      orderBy: { id: 'asc' },
      take: limit,
      select: { id: true },
    })
  ).map((p) => p.id)

  // 캐시에 없는 글이 하나라도 있을 때만 본문을 읽고, 묶음 전체를 한 번에 읽어 나눠 쓴다
  let batch: Promise<Map<number, PostDetail>> | undefined
  let added = 0
  let failed = 0
  for (let i = 0; i < ids.length; i += WARM_CONCURRENCY) {
    await Promise.all(
      ids.slice(i, i + WARM_CONCURRENCY).map(async (id) => {
        try {
          await getPostDetail(id, async () => {
            const detail = (await (batch ??= loadPostDetails(ids))).get(id)
            if (!detail) throw new Error(`글 ${id}을(를) 읽지 못함`)
            added += 1
            return detail
          })
        } catch (e) {
          failed += 1
          console.error('[warm-posts]', id, e)
        }
      })
    )
  }
  return { count: ids.length, added, failed, lastId: ids.at(-1) ?? afterId, done: ids.length < limit }
}
