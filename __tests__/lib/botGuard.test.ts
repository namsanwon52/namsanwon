import { isBlockedCountry, isBlockedUserAgent, isProtectedAdminPath, isValidBoardPath, RateLimiter, MAX_LIST_PAGE } from '@/lib/botGuard'

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'

describe('isBlockedUserAgent', () => {
  it('사람 브라우저·검색엔진·링크 미리보기는 통과', () => {
    for (const ua of [
      CHROME,
      'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      'Mozilla/5.0 (compatible; Yeti/1.1; +https://naver.me/spd)',
      'Mozilla/5.0 (compatible; Daum/4.1; +http://cs.daum.net/faq/15/4118.html?faqId=28966)',
      'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
      'Mozilla/5.0 (iPhone) KAKAOTALK 10.0',
    ]) expect(isBlockedUserAgent(ua)).toBe(false)
  })

  it('SEO·AI 수집기·스크립트·빈 UA는 차단', () => {
    for (const ua of [
      '', null, undefined, 'x',
      'Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)',
      'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.1; +https://openai.com/gptbot)',
      'meta-webindexer/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)',
      'python-requests/2.31.0',
      'curl/8.4.0',
      'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    ]) expect(isBlockedUserAgent(ua)).toBe(true)
  })
})

describe('isBlockedCountry', () => {
  const h = (c?: string) => new Headers(c ? { 'x-vercel-ip-country': c } : {})
  it('중국 접속만 차단, 한국·미국(검색엔진)·헤더 없음(로컬)은 통과', () => {
    expect(isBlockedCountry(h('CN'))).toBe(true)
    expect(isBlockedCountry(h('cn'))).toBe(true)
    for (const c of ['KR', 'US', 'JP', undefined]) expect(isBlockedCountry(h(c))).toBe(false)
  })
})

describe('isValidBoardPath', () => {
  const ok = (p: string) => isValidBoardPath(p.split('/').filter(Boolean))
  it('정상 주소', () => {
    for (const p of ['/board/nt1', '/board/nt1/40069', '/board/com1/write', '/board/com1/123/edit', '/about/photos'])
      expect(ok(p)).toBe(true)
  })
  it('없는 게시판·잘못된 번호·남는 경로는 거절', () => {
    for (const p of ['/board/zzz', '/board/nt1/abc', '/board/nt1/0', '/board/nt1/123/delete', '/board/nt1/1/edit/x', '/board/nt1/99999999'])
      expect(ok(p)).toBe(false)
  })
  it('페이지 상한', () => expect(MAX_LIST_PAGE).toBeGreaterThan(1500))
})

describe('isProtectedAdminPath', () => {
  const need = (p: string) => isProtectedAdminPath(p.split('/').filter(Boolean))
  it('대시보드 첫 화면을 포함한 모든 관리자 화면은 로그인 필요, 로그인 화면만 예외', () => {
    for (const p of ['/admin', '/admin/', '/admin/posts', '/admin/users/3', '/admin/login-x']) expect(need(p)).toBe(true)
    for (const p of ['/admin/login', '/', '/board/nt1', '/api/admin/cache']) expect(need(p)).toBe(false)
  })
})

describe('RateLimiter', () => {
  it('창 안에서 한도를 넘으면 거절, 창이 지나면 다시 허용', () => {
    const r = new RateLimiter(2, 1000)
    expect([r.allow('a', 0), r.allow('a', 1), r.allow('a', 2)]).toEqual([true, true, false])
    expect(r.allow('b', 2)).toBe(true)
    expect(r.allow('a', 1001)).toBe(true)
  })
})
