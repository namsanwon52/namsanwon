import { PrismaClient } from '@prisma/client'

/**
 * Neon은 5분간 요청이 없으면 DB를 재운다(scale to zero). 그동안 Vercel 함수가 들고 있던
 * 연결은 서버 쪽에서 끊기는데, 다음 쿼리가 그 끊긴 연결을 쓰면
 * P1017 "Server has closed the connection" 으로 실패한다(2026-12 운영 로그).
 * 깨어나는 데 몇 초 걸려 P1001/P1002(접속 실패·시간 초과)가 날 수도 있다.
 *
 * 이런 연결 오류는 다시 시도하면 새 연결로 바로 성공하므로 조회 쿼리만 재시도한다.
 * 쓰기(create/update/delete 등)는 끊기기 전에 실제로 반영됐을 수 있어 재시도하지 않는다.
 */
const RETRYABLE_CODES = new Set(['P1017', 'P1001', 'P1002'])
const READ_OPERATIONS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
])
const MAX_RETRIES = 2

export function isRetryableConnectionError(e: unknown): boolean {
  const code = (e as { code?: unknown } | null)?.code
  if (typeof code === 'string' && RETRYABLE_CODES.has(code)) return true
  const msg = e instanceof Error ? e.message : ''
  return /Server has closed the connection|Can't reach database server/i.test(msg)
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** 조회 작업이면 연결 오류 시 최대 MAX_RETRIES번 다시 시도한다. */
export async function withConnectionRetry<T>(
  operation: string,
  run: () => Promise<T>,
  wait: (ms: number) => Promise<unknown> = sleep
): Promise<T> {
  if (!READ_OPERATIONS.has(operation)) return run()
  for (let attempt = 0; ; attempt++) {
    try {
      return await run()
    } catch (e) {
      if (attempt >= MAX_RETRIES || !isRetryableConnectionError(e)) throw e
      await wait(300 * (attempt + 1)) // 0.3s, 0.6s
    }
  }
}

function createClient() {
  return new PrismaClient({ log: process.env.NODE_ENV === 'development' ? ['error'] : [] }).$extends({
    query: {
      $allModels: {
        $allOperations({ operation, args, query }) {
          return withConnectionRetry(operation, () => query(args))
        },
      },
    },
  })
}

type Client = ReturnType<typeof createClient>
const globalForPrisma = globalThis as unknown as { prisma?: Client }

export const prisma = globalForPrisma.prisma ?? createClient()

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma
