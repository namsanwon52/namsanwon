import { unstable_cache, revalidateTag } from 'next/cache'

/**
 * 공개 화면의 DB 조회 결과를 Vercel Data Cache에 저장한다.
 *
 * 공개 레이아웃이 회원 쿠키를 읽어 모든 공개 페이지가 매 요청 렌더링되므로 페이지 단위 캐시
 * (`export const revalidate`)는 동작하지 않는다. 대신 조회 결과를 태그와 함께 캐시하고,
 * 관리자 수정 API가 해당 태그를 즉시 무효화한다. (2026-11 크롤러로 DB 사용량 한도 초과 대응)
 *
 * 주의: 캐시된 함수 안에서는 쿠키·세션을 읽지 말 것. 권한 확인은 호출하는 쪽에서 한다.
 *
 * 시간 만료는 30일(안전망). 1시간으로 두었을 때는 만료될 때마다 재조회가 Neon DB를 깨워
 * 방문이 조금만 있어도 DB가 하루 대부분 깨어 있었다(2026-12, belife와 같은 조치).
 * 내용이 바뀌면 수정 API가 태그를 즉시 비우므로 화면은 바로 갱신된다.
 * DB를 직접 고치는 이관 스크립트를 돌린 뒤에는 관리자 대시보드의 "캐시 비우기" → "옛 글 미리 캐시"를 누른다.
 */
export const CACHE_TAGS = {
  posts: 'posts', // 모든 게시판 목록·홈 최신글 (캐시 비우기에서만 비움. 평소엔 boardTag(code)로 한 게시판씩)
  postDetails: 'post-details', // 모든 글 상세 (캐시 비우기에서만 비움. 평소엔 postTag(id)로 한 건씩)
  slider: 'slider',
  contentBlocks: 'content-blocks',
  history: 'history',
  facility: 'facility',
  donation: 'donation',
} as const

export type CacheTag = (typeof CACHE_TAGS)[keyof typeof CACHE_TAGS] | `board:${string}`

/** 게시판 하나의 목록 태그. 글·댓글이 바뀌면 그 게시판 목록만 비운다. */
export const boardTag = (code: string) => `board:${code}` as const

/** 글 한 건의 상세 캐시 태그. 글 하나를 고치면 그 글만 비운다(전체를 비우면 3만여 건을 다시 읽는다). */
export const postTag = (id: number) => `post:${id}`

export const REVALIDATE_SECONDS = 30 * 24 * 60 * 60

/**
 * 글 상세는 1년. 미리 캐시한 3만여 건이 30일 뒤 한꺼번에 만료되면 그때부터 다시 DB를 깨우기 때문이다.
 * (Vercel은 31일 동안 아무도 열지 않은 항목을 지울 수 있어, 한 달에 한 번 "옛 글 미리 캐시"를 다시 누른다)
 */
export const POST_REVALIDATE_SECONDS = 365 * 24 * 60 * 60

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/

/** 캐시는 JSON으로 저장되어 Date가 문자열로 돌아오므로 다시 Date로 되돌린다. */
export function reviveDates<T>(value: T): T {
  if (typeof value === 'string') {
    return (ISO_DATE_RE.test(value) ? new Date(value) : value) as T
  }
  if (Array.isArray(value)) return value.map(reviveDates) as T
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) out[k] = reviveDates(v)
    return out as T
  }
  return value
}

/**
 * 조회 함수를 캐시한다. 캐시 키는 `key`와 함수 인자로 정해지므로,
 * 조회 조건은 반드시 인자로 넘기고 바깥 변수를 클로저로 참조하지 않는다.
 */
export function cachedQuery<A extends unknown[], R>(
  key: string,
  tags: CacheTag[],
  fn: (...args: A) => Promise<R>
): (...args: A) => Promise<R> {
  const cached = unstable_cache(fn, [key], { tags, revalidate: REVALIDATE_SECONDS })
  return async (...args: A) => reviveDates(await cached(...args))
}

/**
 * 게시판 하나의 목록 캐시. 첫 인자가 게시판 코드이고, 그 게시판 태그(board:<code>)가 붙는다.
 * 다른 게시판에 글이 올라와도 이 캐시는 남는다.
 */
export function cachedBoardQuery<A extends unknown[], R>(
  key: string,
  tags: CacheTag[],
  fn: (code: string, ...args: A) => Promise<R>
): (code: string, ...args: A) => Promise<R> {
  return (code, ...args) => cachedQuery(key, [boardTag(code), CACHE_TAGS.posts, ...tags], fn)(code, ...args)
}

/**
 * 글 한 건의 상세 화면 캐시. 태그가 글마다 달라서 호출할 때 만든다.
 * 그 글(또는 이웃 글)을 고치거나 지울 때 postTag(id)로 그 글 것만 비운다.
 *
 * unstable_cache는 함수의 소스 코드(toString)를 키에 넣는다. 그대로 두면 미리 캐시하는 API와
 * 글 화면의 키가 달라지고 배포 때마다 키가 바뀔 수 있어, 이름으로 고정한다.
 * 대신 저장하는 값의 모양을 바꾸면 name을 바꿔야 한다.
 */
export function cachedPerPost<R>(name: string, id: number, fn: () => Promise<R>): Promise<R> {
  const run = () => fn()
  run.toString = () => name
  const cached = unstable_cache(run, [name, String(id)], {
    tags: [postTag(id), CACHE_TAGS.postDetails],
    revalidate: POST_REVALIDATE_SECONDS,
  })
  return cached().then(reviveDates)
}

/** 데이터 변경 후 호출. 다음 요청부터 바로 새 데이터를 읽는다. */
export function invalidateCache(...tags: CacheTag[]) {
  for (const tag of tags) revalidateTag(tag, { expire: 0 })
}

/** 글 한 건을 등록·수정·삭제한 뒤: 그 글과 이웃 글의 상세 + 그 게시판 목록(과 그 게시판을 쓰는 화면)만 비운다. */
export function invalidatePost(id: number, code: string, neighborIds: number[] = []) {
  for (const n of [id, ...neighborIds]) revalidateTag(postTag(n), { expire: 0 })
  invalidateCache(boardTag(code))
}

/** 관리자 "캐시 비우기": 모든 공개 화면 캐시를 비운다. */
export function invalidateAllCaches() {
  invalidateCache(...(Object.values(CACHE_TAGS) as CacheTag[]))
}
