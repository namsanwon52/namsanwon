/**
 * Cloudinary 배달 URL에 자동 최적화 파라미터를 붙인다 (서버·클라이언트 공용, SDK 불필요).
 *
 * - f_webp: WebP 한 가지 포맷으로 고정. f_auto는 브라우저마다 AVIF/WebP/JPG를 따로 만들어
 *   변환 수가 최대 3배가 됐다(2026-12 무료 한도 초과로 계정 정지). WebP는 모든 최신 브라우저가 지원한다.
 * - q_auto: 화질을 눈에 띄지 않는 선에서 자동 압축
 * - c_limit,w_N: 표시 크기에 맞춰 줄이되 원본보다 키우지 않음
 *
 * Cloudinary는 변환 결과(derived)를 한 번 만들어 저장·CDN 캐시하므로, URL이 같으면 다시
 * 연산하지 않는다. 대신 URL 조합이 늘어날수록 변환 크레딧이 늘어나므로 너비는 반드시
 * WIDTHS 버킷 중 하나로 맞춘다 (임의 너비 금지). 버킷은 목록용 640, 상세·배너용 1280 두 가지뿐이라
 * 이미지 한 장당 변환은 최대 2개다. 버킷을 늘리면 사진 수(약 2만)만큼 변환이 늘어나니 신중히.
 *
 * Cloudinary 이미지가 아니거나(옛 Vercel Blob, 로컬 파일) 이미 변환 파라미터가 붙은 URL은 그대로 둔다.
 * ⚠️ DB에는 변환 없는 원본 URL만 저장해야 한다 (lib/storage.ts의 keyFromUrl이 원본 형태를 기대).
 */

export const WIDTHS = [640, 1280] as const

const UPLOAD_SEGMENT = '/image/upload/'
const CLOUDINARY_IMAGE_RE = /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\//

/** 요청 너비 이상인 가장 작은 버킷 (최대 1280) */
export function bucketWidth(width: number): number {
  return WIDTHS.find((w) => w >= width) ?? WIDTHS[WIDTHS.length - 1]
}

export function cldImage(url: string | null | undefined, width: number): string {
  if (!url || !CLOUDINARY_IMAGE_RE.test(url)) return url ?? ''
  const idx = url.indexOf(UPLOAD_SEGMENT) + UPLOAD_SEGMENT.length
  const rest = url.slice(idx)
  // 버전(v123/) 또는 폴더로 바로 시작하지 않으면 이미 변환이 붙어 있다고 본다
  const firstSeg = rest.split('/')[0]
  if (/^[a-z]{1,3}_/.test(firstSeg) && !/^v\d+$/.test(firstSeg)) return url
  const w = bucketWidth(width)
  // 썸네일도 q_auto(good). eco는 용량이 8% 작지만 화면이 흐려 보인다는 피드백으로 쓰지 않는다
  const quality = 'q_auto'
  return `${url.slice(0, idx)}f_webp,${quality},c_limit,w_${w}/${rest}`
}

/** 화면 폭 기준 반응형 srcSet (Cloudinary 이미지가 아니면 undefined → 브라우저가 src 사용) */
export function responsiveSrcSet(url: string | null | undefined, widths: readonly number[] = WIDTHS) {
  if (!url || !CLOUDINARY_IMAGE_RE.test(url)) return undefined
  return widths.map((w) => `${cldImage(url, w)} ${w}w`).join(', ')
}

/** 게시글 본문 HTML 안의 Cloudinary <img> src를 최적화 URL로 바꾼다 (공개 화면 렌더 전용) */
export function optimizeHtmlImages(html: string, width = 1280): string {
  if (!html) return html
  return html.replace(
    /(<img\b[^>]*?\ssrc=)(["']?)(https:\/\/res\.cloudinary\.com\/[^"'\s>]+)\2/gi,
    (_m, prefix, quote, src) => `${prefix}${quote || '"'}${cldImage(src, width)}${quote || '"'}`,
  )
}
