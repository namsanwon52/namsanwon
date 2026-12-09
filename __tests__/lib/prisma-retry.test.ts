jest.mock('@prisma/client', () => ({ PrismaClient: jest.fn(() => ({ $extends: jest.fn() })) }))

import { withConnectionRetry, isRetryableConnectionError } from '@/lib/prisma'

const closed = Object.assign(new Error('Server has closed the connection.'), { code: 'P1017' })
const noWait = () => Promise.resolve()

describe('withConnectionRetry', () => {
  it('끊긴 연결(P1017)로 실패한 조회는 다시 시도해 성공한다', async () => {
    const run = jest.fn().mockRejectedValueOnce(closed).mockResolvedValueOnce('ok')
    await expect(withConnectionRetry('findUnique', run, noWait)).resolves.toBe('ok')
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('최대 2번까지만 다시 시도한다', async () => {
    const run = jest.fn().mockRejectedValue(closed)
    await expect(withConnectionRetry('findMany', run, noWait)).rejects.toBe(closed)
    expect(run).toHaveBeenCalledTimes(3)
  })

  it('쓰기 작업은 다시 시도하지 않는다 (중복 반영 방지)', async () => {
    const run = jest.fn().mockRejectedValue(closed)
    await expect(withConnectionRetry('create', run, noWait)).rejects.toBe(closed)
    await expect(withConnectionRetry('update', run, noWait)).rejects.toBe(closed)
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('연결 오류가 아니면 다시 시도하지 않는다', async () => {
    const other = Object.assign(new Error('Unique constraint failed'), { code: 'P2002' })
    const run = jest.fn().mockRejectedValue(other)
    await expect(withConnectionRetry('findFirst', run, noWait)).rejects.toBe(other)
    expect(run).toHaveBeenCalledTimes(1)
  })
})

describe('isRetryableConnectionError', () => {
  it('접속 관련 코드와 메시지를 알아본다', () => {
    expect(isRetryableConnectionError({ code: 'P1001' })).toBe(true)
    expect(isRetryableConnectionError(new Error("Can't reach database server at x"))).toBe(true)
    expect(isRetryableConnectionError({ code: 'P2025' })).toBe(false)
    expect(isRetryableConnectionError(null)).toBe(false)
  })
})
