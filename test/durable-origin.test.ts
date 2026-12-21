import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { GameRoom } from '#server/room/durable'

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    ctx: unknown
    constructor(ctx: unknown) {
      this.ctx = ctx
    }
  },
}))
vi.mock('#server/room/stats', () => ({
  saveStats: vi.fn(),
}))

class FakeResponse {
  status: number
  headers = new Headers()
  webSocket?: unknown
  constructor(_body?: unknown, init?: { status?: number, webSocket?: unknown }) {
    this.status = init?.status ?? 200
    this.webSocket = init?.webSocket
  }
}

class FakeWebSocketPair {
  0 = {}
  1 = {}
}

class FakeWebSocketRequestResponsePair {
  constructor(_request: string, _response: string) {}
}

const realResponse = globalThis.Response
const realWebSocketPair = (globalThis as { WebSocketPair?: unknown }).WebSocketPair

beforeAll(() => {
  vi.stubGlobal('Response', FakeResponse)
  vi.stubGlobal('WebSocketPair', FakeWebSocketPair)
  vi.stubGlobal('WebSocketRequestResponsePair', FakeWebSocketRequestResponsePair)
})

afterAll(() => {
  vi.stubGlobal('Response', realResponse)
  vi.stubGlobal('WebSocketPair', realWebSocketPair)
  vi.stubGlobal('WebSocketRequestResponsePair', undefined)
})

function makeRoom() {
  const ctx = {
    setWebSocketAutoResponse: vi.fn(),
    blockConcurrencyWhile: vi.fn(),
    acceptWebSocket: vi.fn(),
    getWebSockets: vi.fn(() => []),
    storage: {
      get: vi.fn(async () => undefined),
      put: vi.fn(async () => {}),
      delete: vi.fn(async () => {}),
      list: vi.fn(async () => new Map()),
    },
  }
  const room = new GameRoom(ctx as never, {} as never)
  return { room, ctx }
}

describe('durable room websocket origin', () => {
  it('refuses a cross-origin upgrade', async () => {
    const { room, ctx } = makeRoom()
    const request = new Request('https://amboo.win/room/abcd1234', {
      headers: { upgrade: 'websocket', origin: 'https://evil.example' },
    })
    const response = await room.fetch(request) as unknown as FakeResponse
    expect(response.status).toBe(403)
    expect(ctx.acceptWebSocket).not.toHaveBeenCalled()
  })

  it('allows an upgrade without an Origin header', async () => {
    const { room, ctx } = makeRoom()
    const request = new Request('https://amboo.win/room/abcd1234', {
      headers: { upgrade: 'websocket' },
    })
    const response = await room.fetch(request) as unknown as FakeResponse
    expect(response.status).toBe(101)
    expect(ctx.acceptWebSocket).toHaveBeenCalledOnce()
  })

  it('allows a same-origin upgrade', async () => {
    const { room, ctx } = makeRoom()
    const request = new Request('https://amboo.win/room/abcd1234', {
      headers: { upgrade: 'websocket', origin: 'https://amboo.win' },
    })
    const response = await room.fetch(request) as unknown as FakeResponse
    expect(response.status).toBe(101)
    expect(ctx.acceptWebSocket).toHaveBeenCalledOnce()
  })
})
