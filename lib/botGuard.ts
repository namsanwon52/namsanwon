// 봇 요청을 DB에 닿기 전에 거르는 규칙 모음. proxy.ts가 쓴다. (belife의 같은 이름 파일을 옮겨 온 것)
//
// 여기 함수는 DB·네트워크를 쓰지 않는다(요청 헤더·주소만 보고 판단).
// 캐시는 "같은 주소"만 막아 주므로, 봇이 캐시에 없는 옛 글이나 없는 주소를 훑으면
// 그때마다 Neon DB가 깨어난다(무료 플랜 월 100 CU-시간). 그런 요청을 앞단에서 끊는다.
import { BOARD_META } from './board'

/**
 * 막을 User-Agent. 사이트에 도움이 안 되면서 수천 페이지를 훑는 SEO·AI 수집기와 스크립트 도구.
 * 검색 노출에 필요한 Googlebot·Yeti(네이버)·Daumoa(다음)·Bingbot과 카카오톡 링크 미리보기는 막지 않는다.
 * 페이스북 수집기(facebookexternalhit)는 링크 미리보기용이지만 하루 1,200회 넘게 글을 훑어
 * DB를 깨워서 막는다(2026-12). 그래서 페이스북·인스타그램에 링크를 올리면 미리보기가 나오지 않는다.
 */
const BLOCKED_UA_NAMES = [
  // SEO 분석 크롤러
  'AhrefsBot', 'SemrushBot', 'MJ12bot', 'DotBot', 'BLEXBot', 'DataForSeoBot', 'Barkrowler',
  'serpstatbot', 'SeekportBot', 'MegaIndex', 'Seznam', 'PetalBot', 'Bytespider', 'Baiduspider',
  'YandexBot', 'Sogou', 'Qwantbot',
  // AI 학습·수집
  'GPTBot', 'ClaudeBot', 'anthropic-ai', 'CCBot', 'Amazonbot', 'meta-externalagent', 'meta-webindexer',
  'PerplexityBot', 'ImagesiftBot', 'Diffbot', 'omgili', 'cohere-ai', 'Timpibot',
  // 페이스북 수집기
  'facebookexternalhit', 'facebookcatalog',
  // 스크립트 도구
  'python-requests', 'python-urllib', 'aiohttp', 'Go-http-client', 'Scrapy', 'libwww-perl',
  'Java/', 'okhttp', 'node-fetch', 'undici', 'zgrab', 'masscan', 'Nuclei', 'sqlmap', 'curl/', 'Wget',
]

const BLOCKED_UA = new RegExp(
  BLOCKED_UA_NAMES.map((s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|'),
  'i',
)

/** robots.txt에서 막을 수집기(정직한 봇은 robots만으로도 멈춘다). */
export const ROBOTS_BLOCKED_AGENTS = [
  'GPTBot', 'ClaudeBot', 'anthropic-ai', 'CCBot', 'Amazonbot', 'meta-externalagent', 'meta-webindexer',
  'PerplexityBot', 'Bytespider', 'Baiduspider', 'AhrefsBot', 'SemrushBot', 'MJ12bot', 'DotBot',
  'PetalBot', 'BLEXBot', 'DataForSeoBot', 'YandexBot',
]

/** User-Agent가 비었거나(너무 짧거나) 차단 목록에 있으면 true. */
export function isBlockedUserAgent(ua: string | null | undefined): boolean {
  if (!ua || ua.trim().length < 8) return true
  return BLOCKED_UA.test(ua)
}

/**
 * 막을 접속 국가(ISO 2글자). Vercel이 요청마다 x-vercel-ip-country 헤더로 알려 준다.
 * 중국(China Telecom 등)에서 브라우저인 척하는 수집 접속이 하루 1,300회 넘게 들어와 막는다(2026-12).
 */
export const BLOCKED_COUNTRIES = new Set(['CN'])

export function isBlockedCountry(headers: Headers): boolean {
  const country = headers.get('x-vercel-ip-country')?.toUpperCase()
  return !!country && BLOCKED_COUNTRIES.has(country)
}

export function isKnownBoardCategory(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(BOARD_META, code)
}

/** 글 번호 형식(양의 정수, 7자리 이하) */
export function isValidPostId(seg: string): boolean {
  return /^[1-9]\d{0,6}$/.test(seg)
}

/** 목록 ?page= 상한. 가장 큰 게시판(사진 1.5만여 건)도 1,500쪽 안쪽이다. */
export const MAX_LIST_PAGE = 3000

/**
 * /board/... 주소 형식 검사. 맞지 않으면 페이지·DB에 가지 않고 404.
 * 허용: /board/<게시판>, /board/<게시판>/write, /board/<게시판>/<번호>, /board/<게시판>/<번호>/edit
 */
export function isValidBoardPath(parts: string[]): boolean {
  if (parts[0] !== 'board' || parts.length < 2) return true
  if (!isKnownBoardCategory(parts[1])) return false
  if (parts.length === 2) return true
  if (parts.length === 3) return parts[2] === 'write' || isValidPostId(parts[2])
  if (parts.length === 4) return isValidPostId(parts[2]) && parts[3] === 'edit'
  return false
}

/** 로그인이 필요한 관리자 화면인지. 대시보드 첫 화면(/admin)도 포함하고 로그인 화면만 뺀다. */
export function isProtectedAdminPath(parts: string[]): boolean {
  return parts[0] === 'admin' && parts[1] !== 'login'
}

/** 요청 IP. Vercel은 x-real-ip / x-forwarded-for를 채운다. */
export function clientIp(headers: Headers): string {
  return headers.get('x-real-ip') ?? headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
}

/**
 * 메모리 기반 고정 창 횟수 제한. 인스턴스마다 따로 세므로 정확한 전역 제한은 아니고,
 * 한 IP가 짧은 시간에 쏟아붓는 것을 끊는 용도다.
 */
export class RateLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>()
  constructor(private readonly limit: number, private readonly windowMs: number) {}

  allow(key: string, now = Date.now()): boolean {
    const hit = this.hits.get(key)
    if (!hit || now >= hit.resetAt) {
      if (this.hits.size > 10_000) this.hits.clear() // 메모리 상한
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs })
      return true
    }
    hit.count += 1
    return hit.count <= this.limit
  }
}
