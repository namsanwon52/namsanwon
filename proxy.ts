import { withAuth, type NextRequestWithAuth } from 'next-auth/middleware'
import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server'
import { MAX_LIST_PAGE, RateLimiter, clientIp, isBlockedCountry, isBlockedUserAgent, isProtectedAdminPath, isValidBoardPath } from '@/lib/botGuard'

// 1) 봇 거르기: DB를 깨울 수 있는 요청을 페이지에 닿기 전에 막는다. 헤더·주소만 보고 판단하며
//    DB 연결은 열지 않는다. 규칙은 lib/botGuard.ts.
// 2) 관리자 화면 로그인 확인(NextAuth). /admin/login 제외.

const adminAuth = withAuth(() => NextResponse.next(), { pages: { signIn: '/admin/login' } })

/** 검색어(?q=)가 붙은 목록 요청: IP당 1분 20회. 검색어마다 캐시가 따로라 매번 DB를 조회한다. */
const searchLimiter = new RateLimiter(20, 60_000)

function notFound() {
  return new NextResponse(
    '<!doctype html><meta charset="utf-8"><title>페이지를 찾을 수 없습니다</title>' +
      '<p style="font-family:sans-serif;text-align:center;margin-top:20vh">페이지를 찾을 수 없습니다. <a href="/">홈으로</a></p>',
    { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } },
  )
}

export function proxy(request: NextRequest, event: NextFetchEvent) {
  const { pathname, searchParams } = request.nextUrl

  if (isBlockedUserAgent(request.headers.get('user-agent')) || isBlockedCountry(request.headers)) {
    return new NextResponse('Forbidden', { status: 403 })
  }

  const parts = pathname.split('/').filter(Boolean)
  if (parts[0] === 'board') {
    if (!isValidBoardPath(parts)) return notFound()
    if (parts.length === 2) {
      const page = Number(searchParams.get('page') ?? '1')
      if (!Number.isFinite(page) || page > MAX_LIST_PAGE) return notFound()
      if (searchParams.get('q')?.trim() && !searchLimiter.allow(clientIp(request.headers))) {
        return new NextResponse('요청이 너무 많습니다. 잠시 후 다시 시도해주세요.', {
          status: 429,
          headers: { 'retry-after': '60', 'content-type': 'text/plain; charset=utf-8' },
        })
      }
    }
  }

  if (isProtectedAdminPath(parts)) {
    return adminAuth(request as NextRequestWithAuth, event)
  }
  return NextResponse.next()
}

export const config = {
  // 정적 파일·robots.txt·sitemap은 제외(봇도 robots.txt는 읽어야 한다)
  matcher: ['/((?!_next/|images/|uploads/|crawled/|favicon|robots\\.txt|sitemap\\.xml|.*\\.(?:png|jpe?g|gif|webp|avif|svg|ico|css|js|map|txt|xml|woff2?)$).*)'],
}
