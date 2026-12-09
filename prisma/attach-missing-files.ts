/**
 * 이미 이관된 글 중 첨부가 하나도 없는 글에, 구 사이트(namsanwon.or.kr)의 첨부를 받아 붙인다.
 * (예: 2026-11 공지사항 > 예산(nt2) 글 44건은 본문만 이관되고 PDF 첨부가 빠져 있었음)
 *
 * 입력: crawl-live-boards.ts 가 만든 JSON
 * - DB에 같은 번호·같은 게시판 글이 있고, 그 글에 첨부가 0개일 때만 붙인다 (재실행해도 중복되지 않음).
 * - PDF는 image 리소스로 올려 목록·상세에서 첫 페이지 미리보기가 나온다. 다운로드는 /api/files/<id>.
 * - 그 밖의 문서는 raw, 이미지는 WebP로 줄여서 올린다.
 * - 기본은 dry-run. 실제 반영은 --apply.
 *
 * 실행: npx tsx prisma/attach-missing-files.ts <crawl.json> [--apply]
 */
import 'dotenv/config';
import fs from 'fs';
import { PrismaClient } from '@prisma/client';
import { put } from '../lib/storage';
import { optimizeImage, IMAGE_MAX_WIDTH } from '../lib/image-optimize';

const prisma = new PrismaClient();
const BASE = 'http://namsanwon.or.kr';

type Crawled = { idx: number; code: string; title: string; files: { no: number; name: string }[]; err?: string };

const isImg = (n: string) => /\.(jpe?g|png|gif|bmp|webp)$/i.test(n);
const isPdf = (n: string) => /\.pdf$/i.test(n);

async function download(r: Crawled, no: number): Promise<Buffer> {
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(`${BASE}/admin/bbs/down.php?code=${r.code}&idx=${r.idx}&no=${no}`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
      });
      if (!res.ok) throw new Error(`download ${res.status}`);
      const buf = Buffer.from(new Uint8Array(await res.arrayBuffer()));
      if (buf.length < 100) throw new Error(`too small (${buf.length}B)`);
      return buf;
    } catch (e) {
      if (i === 2) throw e;
      await new Promise((ok) => setTimeout(ok, 1000 * (i + 1)));
    }
  }
  throw new Error('unreachable');
}

async function main() {
  const file = process.argv[2];
  if (!file || file.startsWith('--')) {
    console.error('사용법: npx tsx prisma/attach-missing-files.ts <crawl.json> [--apply]');
    process.exit(1);
  }
  const apply = process.argv.includes('--apply');
  // 윈도우 바로가기(.lnk)는 실수로 올라간 파일이라 옮기지 않는다
  const rows: Crawled[] = (JSON.parse(fs.readFileSync(file, 'utf8')) as Crawled[])
    .filter((r) => !r.err)
    .map((r) => ({ ...r, files: r.files.filter((f) => !/\.lnk$/i.test(f.name)) }))
    .filter((r) => r.files.length);

  const posts = await prisma.post.findMany({
    where: { id: { in: rows.map((r) => r.idx) } },
    select: { id: true, code: true, _count: { select: { files: true } } },
  });
  const byId = new Map(posts.map((p) => [p.id, p]));
  const targets = rows.filter((r) => {
    const p = byId.get(r.idx);
    return p && p.code === r.code && p._count.files === 0;
  });
  const notInDb = rows.filter((r) => !byId.get(r.idx) || byId.get(r.idx)!.code !== r.code);

  console.log(`첨부 있는 글 ${rows.length}건 → 붙일 대상 ${targets.length}건 (첨부 ${targets.reduce((a, r) => a + r.files.length, 0)}개)`);
  console.log(`이미 첨부가 있어 건너뜀 ${rows.length - targets.length - notInDb.length}건, DB에 없는 글 ${notInDb.length}건`);
  for (const r of notInDb) console.log(`  DB에 없음: #${r.idx} ${r.code} ${r.title}`);
  if (!apply) {
    console.log('\n(dry-run) 반영하려면 --apply');
    await prisma.$disconnect();
    return;
  }

  let uploaded = 0;
  let failed = 0;
  for (const r of targets) {
    for (const f of r.files) {
      try {
        const buf = await download(r, f.no);
        const base = `attachments/${r.code}/${r.idx}-${f.no}-${f.name.replace(/\s+/g, '_')}`;
        let url: string;
        let filename = f.name;
        if (isImg(f.name)) {
          const img = await optimizeImage(buf, f.name, { maxWidth: IMAGE_MAX_WIDTH });
          url = (await put(`attachments/${r.code}/${r.idx}-${f.no}-${img.filename}`, img.data, { contentType: img.contentType })).url;
          filename = img.filename;
        } else if (isPdf(f.name)) {
          url = (await put(base, buf, { contentType: 'application/pdf', asImage: true })).url;
        } else {
          url = (await put(base, buf, { contentType: 'application/octet-stream' })).url;
        }
        await prisma.file.create({ data: { postId: r.idx, url, filename } });
        uploaded++;
        console.log(`  ✅ #${r.idx} ${f.name} (${Math.round(buf.length / 1024)}KB)`);
      } catch (e) {
        failed++;
        console.error(`  ❌ #${r.idx} ${f.name}:`, e instanceof Error ? e.message : e);
      }
    }
  }
  console.log(`\n완료: 첨부 ${uploaded}개, 실패 ${failed}개`);
  console.log('화면 반영: 관리자 대시보드에서 [캐시 비우기]를 누르세요 (공개 화면 캐시 만료 30일).');
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
