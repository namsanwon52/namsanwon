const revalidateTag = jest.fn()
const unstable_cache = jest.fn((fn: () => unknown) => fn)
jest.mock('next/cache', () => ({ unstable_cache: (...a: unknown[]) => (unstable_cache as any)(...a), revalidateTag: (...a: unknown[]) => revalidateTag(...a) }))

import { invalidatePost, invalidateAllCaches, cachedPerPost, cachedBoardQuery, postTag, boardTag, CACHE_TAGS, POST_REVALIDATE_SECONDS } from '@/lib/cache'

beforeEach(() => {
  revalidateTag.mockReset()
  unstable_cache.mockClear()
})

describe('캐시 무효화', () => {
  it('글 한 건 수정: 그 글 상세와 그 게시판 목록만 비운다', () => {
    invalidatePost(123, 'nt1')
    const tags = revalidateTag.mock.calls.map((c) => c[0])
    expect(tags).toEqual(expect.arrayContaining(['post:123', 'board:nt1']))
    expect(tags).not.toContain(CACHE_TAGS.posts)
    expect(tags).not.toContain(CACHE_TAGS.postDetails)
  })

  it('캐시 비우기: 전체 글 상세를 포함해 모든 태그를 비운다', () => {
    invalidateAllCaches()
    const tags = revalidateTag.mock.calls.map((c) => c[0])
    for (const t of Object.values(CACHE_TAGS)) expect(tags).toContain(t)
  })
})

describe('cachedPerPost', () => {
  it('글마다 다른 키·태그로 1년 캐시하고 날짜를 Date로 되돌린다', async () => {
    const row = await cachedPerPost('x-v1', 7, async () => ({ id: 7, createdAt: '2026-12-01T00:00:00.000Z' }))
    expect(unstable_cache).toHaveBeenCalledWith(expect.any(Function), ['x-v1', '7'], {
      tags: [postTag(7), CACHE_TAGS.postDetails],
      revalidate: POST_REVALIDATE_SECONDS,
    })
    expect((row as { createdAt: unknown }).createdAt).toBeInstanceOf(Date)
  })

  it('조회 함수의 코드가 달라도 키에 들어가는 문자열은 같다 (미리 캐시와 글 화면이 같은 항목을 쓴다)', async () => {
    await cachedPerPost('x-v1', 7, async () => 1)
    await cachedPerPost('x-v1', 7, async () => 1 + 1)
    const keys = unstable_cache.mock.calls.map(([fn]) => fn.toString())
    expect(keys).toEqual(['x-v1', 'x-v1'])
  })
})

describe('게시판별 목록', () => {
  it('cachedBoardQuery는 그 게시판 태그와 전체 비우기용 태그를 붙인다', async () => {
    await cachedBoardQuery('list', [CACHE_TAGS.contentBlocks], async (code: string, page: number) => [code, page])('com3', 2)
    expect((unstable_cache.mock.calls[0] as unknown[])[2]).toMatchObject({ tags: [boardTag('com3'), CACHE_TAGS.posts, CACHE_TAGS.contentBlocks] })
  })
})

describe('이웃 글 캐시', () => {
  it('invalidatePost에 이웃 id를 넘기면 그 글들만 추가로 비운다', () => {
    invalidatePost(10, 'nt1', [9, 11])
    expect(revalidateTag.mock.calls.map((c) => c[0])).toEqual(['post:10', 'post:9', 'post:11', 'board:nt1'])
  })
})
