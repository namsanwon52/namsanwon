const revalidateTag = jest.fn()
const unstable_cache = jest.fn((fn: () => unknown) => fn)
jest.mock('next/cache', () => ({ unstable_cache: (...a: unknown[]) => (unstable_cache as any)(...a), revalidateTag: (...a: unknown[]) => revalidateTag(...a) }))

import { invalidatePost, invalidateAllCaches, cachedPostDetail, postTag, CACHE_TAGS, REVALIDATE_SECONDS } from '@/lib/cache'

beforeEach(() => {
  revalidateTag.mockReset()
  unstable_cache.mockClear()
})

describe('캐시 무효화', () => {
  it('글 한 건 수정: 그 글 상세와 목록류만 비운다 (다른 글 상세는 남김)', () => {
    invalidatePost(123)
    const tags = revalidateTag.mock.calls.map((c) => c[0])
    expect(tags).toEqual(expect.arrayContaining(['post:123', CACHE_TAGS.posts]))
    expect(tags).not.toContain(CACHE_TAGS.postDetails)
  })

  it('캐시 비우기: 전체 글 상세를 포함해 모든 태그를 비운다', () => {
    invalidateAllCaches()
    const tags = revalidateTag.mock.calls.map((c) => c[0])
    for (const t of Object.values(CACHE_TAGS)) expect(tags).toContain(t)
  })
})

describe('cachedPostDetail', () => {
  it('글마다 다른 키·태그로 30일 캐시하고 날짜를 Date로 되돌린다', async () => {
    const row = await cachedPostDetail(7, async () => ({ id: 7, createdAt: '2026-12-01T00:00:00.000Z' }))
    expect(unstable_cache).toHaveBeenCalledWith(expect.any(Function), ['post-detail', '7'], {
      tags: [postTag(7), CACHE_TAGS.postDetails],
      revalidate: REVALIDATE_SECONDS,
    })
    expect(REVALIDATE_SECONDS).toBe(30 * 24 * 60 * 60)
    expect((row as { createdAt: unknown }).createdAt).toBeInstanceOf(Date)
  })
})

describe('이웃 글 캐시', () => {
  it('invalidatePost에 이웃 id를 넘기면 그 글들만 추가로 비운다 (null은 무시)', () => {
    revalidateTag.mockReset()
    invalidatePost(10, 9, null)
    const tags = revalidateTag.mock.calls.map((c) => c[0])
    expect(tags).toEqual(expect.arrayContaining(['post:10', 'post:9', CACHE_TAGS.posts]))
    expect(tags).not.toContain('post:null')
    expect(tags).not.toContain(CACHE_TAGS.postDetails)
  })
})
