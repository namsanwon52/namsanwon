import type { Metadata } from 'next'
import Link from 'next/link'
import Image from 'next/image'
import { BOARD_META, getBoardMeta, findBoardContext } from '@/lib/board'
import PageBanner from '@/components/namsanwon/PageBanner'
import PageTitle from '@/components/namsanwon/PageTitle'
import { prisma } from '@/lib/prisma'
import { cachedQuery, boardTag, CACHE_TAGS } from '@/lib/cache'
import BoardLocalNav from '@/components/namsanwon/BoardLocalNav'


export const metadata: Metadata = { title: '남산원 역사사진' }
const getPhotos = cachedQuery('about-photos', [boardTag('com6'), CACHE_TAGS.posts], () =>
  prisma.post.findMany({
    where: { code: 'com6' },
    orderBy: { createdAt: 'desc' },
    take: 60,
    include: { files: { take: 1 } },
  })
)
export const crumbs=['남산원', '남산원 역사사진'];

// File 썸네일이 없으면 본문 HTML의 첫 이미지 사용 (관리자 신규 등록 대비)
function firstImageFromContent(html: string): string | null {
  const m = html.match(/<img[^>]*\ssrc=["']([^"']+)["']/i)
  return m ? m[1] : null
}

export default async function PhotosPage() {
  const posts = await getPhotos()

  const ctx = findBoardContext('com6')

  return (
    <>
      <PageBanner
        title="남산원 역사사진"
        desc="사진으로 만나는 남산원의 시간들입니다."
      />

      {ctx && <BoardLocalNav section={ctx.section} activeCode={ctx.localItem.code} />}
      <div className="boardArea">
        <PageTitle title="남산원 역사사진" crumbs={crumbs} />
      <div className="subContent">
        {posts.length === 0 ? (
          <div className="contentCard">
            <p className="emptyNote">등록된 사진이 없습니다.</p>
          </div>
        ) : (
          <div className="albumGrid">
            {posts.map((post) => {
              const thumb = post.files[0]?.url ?? firstImageFromContent(post.content)
              return (
                <Link key={post.id} href={`/board/com6/${post.id}`} className="albumCard">
                  <span className="albumThumb">
                    {thumb ? (
                      <Image src={thumb} alt={post.title} fill sizes="(max-width: 560px) 50vw, 25vw" />
                    ) : null}
                  </span>
                  <strong>{post.title}</strong>
                </Link>
              )
            })}
          </div>
        )}
      </div>
      </div>
    </>
  )
}
