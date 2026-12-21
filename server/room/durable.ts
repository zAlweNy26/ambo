/// <reference path="./workers.d.ts" />
import type { Connection, RoomHost, RoomState, Session } from '#server/room/core'
import { DurableObject } from 'cloudflare:workers'
import { createDb } from 'void/db'
import { createRoom, dispatch, ROOM_TTL, saveFinalStats } from '#server/room/core'
import { saveStats } from '#server/room/stats'
import { initRoom, loadRoomWithGeneration, saveRoom } from '#server/room/storage'

export interface Env {
  DB: Parameters<typeof createDb>[0]
  ROOMS: DurableObjectNamespace<GameRoom>
}

function connection(ws: WebSocket): Connection {
  return {
    session: (ws.deserializeAttachment() ?? {}) as Session,
    setSession: session => ws.serializeAttachment(session),
    send(message) {
      try {
        ws.send(JSON.stringify(message))
      }
      catch {} // the socket closed meanwhile; it reconnects and gets the full state
    },
  }
}

// One live game in production: its state survives restarts in the object's storage, and sockets hibernate between draws
export class GameRoom extends DurableObject<Env> {
  private state: RoomState | undefined
  private generation: number | undefined

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    // Heartbeats are answered without waking the object
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
    ctx.blockConcurrencyWhile(async () => {
      const loaded = await loadRoomWithGeneration(ctx.storage)
      this.state = loaded?.state
      this.generation = loaded?.generation
    })
  }

  async init(id: string, host: string) {
    if (this.state) return false
    this.state = createRoom(id, host)
    await initRoom(this.ctx.storage, this.state)
    this.generation = 0
    // Cards and claims are kept for a day at most
    await this.ctx.storage.setAlarm(this.state.createdAt + ROOM_TTL)
    return true
  }

  // What the join form shows before a player joins; undefined when the game doesn't exist
  info() {
    return this.state && { price: this.state.price }
  }

  override async fetch(request: Request) {
    if (request.headers.get('upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 })
    const origin = request.headers.get('origin')
    if (origin && origin !== new URL(request.url).origin) return new Response('Forbidden origin', { status: 403 })
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server)
    return new Response(null, { status: 101, webSocket: client })
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message === 'string') await dispatch(this.host(), connection(ws), message)
  }

  override async alarm() {
    await saveFinalStats(this.host())
    await this.host().clear()
  }

  private host(): RoomHost {
    return {
      state: this.state,
      connections: () => this.ctx.getWebSockets().map(connection),
      save: async (changes) => {
        this.generation = await saveRoom(this.ctx.storage, this.state!, changes, this.generation ?? null)
      },
      clear: async () => {
        this.state = undefined
        await this.ctx.storage.deleteAlarm()
        await this.ctx.storage.deleteAll()
        for (const ws of this.ctx.getWebSockets()) ws.close(1000, 'closed')
      },
      stats: () => saveStats(createDb(this.env.DB), this.state!),
    }
  }
}
