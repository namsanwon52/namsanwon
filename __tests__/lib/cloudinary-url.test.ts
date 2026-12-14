import { cldImage, bucketWidth, responsiveSrcSet, WIDTHS } from '@/lib/cloudinary-url'
import { pdfThumbUrl } from '@/lib/file-url'
import loader from '@/lib/cloudinary-loader'

const SRC = 'https://res.cloudinary.com/demo/image/upload/v1/gallery/a.jpg'

// Cloudinary 무료 한도(월 25크레딧) 때문에 이미지 한 장당 변환 버전은 최대 2개로 묶는다.
describe('Cloudinary 변환 URL', () => {
  it('너비 버킷은 640·1280 두 가지뿐이다', () => {
    expect(WIDTHS).toEqual([640, 1280])
    expect([1, 320, 640].map(bucketWidth)).toEqual([640, 640, 640])
    expect([641, 960, 1280, 1600, 3840].map(bucketWidth)).toEqual([1280, 1280, 1280, 1280, 1280])
  })

  it('포맷은 f_auto 대신 f_webp 하나로 고정한다', () => {
    expect(cldImage(SRC, 300)).toBe('https://res.cloudinary.com/demo/image/upload/f_webp,q_auto,c_limit,w_640/v1/gallery/a.jpg')
    expect(cldImage(SRC, 1600)).toContain('f_webp,q_auto,c_limit,w_1280/')
  })

  it('어떤 너비를 요청해도 생성되는 URL은 2종류뿐이다 (next/image 로더 포함)', () => {
    const urls = new Set([16, 320, 640, 750, 960, 1080, 1280, 1920, 3840].map((w) => loader({ src: SRC, width: w })))
    expect(urls.size).toBe(2)
    expect(responsiveSrcSet(SRC)!.split(', ')).toHaveLength(2)
  })

  it('PDF 썸네일도 같은 버킷을 쓴다', () => {
    const pdf = 'https://res.cloudinary.com/demo/image/upload/v1/teamfiles/b.pdf'
    expect(pdfThumbUrl(pdf, 960)).toBe('https://res.cloudinary.com/demo/image/upload/pg_1,q_auto,c_limit,w_1280/v1/teamfiles/b.jpg')
  })
})
