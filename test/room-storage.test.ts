import type { RoomState } from '#server/room/core'
import type { RoomStorage } from '#server/room/storage'
import { describe, expect, it, vi } from 'vitest'
import { createRoom, handle } from '#server/room/core'
import { loadRoom, rebuildRoom, roomRecords, saveRoom } from '#server/room/storage'

const HOST = '00000000-0000-4000-8000-000000000001'
const P1 = 'a1a1a1a1-0000-4000-8000-000000000002'
const P2 = 'b2b2b2b2-0000-4000-8000-000000000003'

// Same sample cartella as the home page; row 1 is 4 21 43 62 85
const CARD = [
  4, 0, 21, 0, 43, 0, 62, 0, 85,
  0, 13, 0, 37, 48, 0, 66, 0, 88,
  9, 0, 28, 0, 0, 58, 0, 74, 90,
]

const clone = <T>(value: T): T => structuredClone(value)
const playerId = (i: number) => `00000000-0000-4000-9000-${String(i).padStart(12, '0')}`

// In-memory stand-in for Durable Object storage, recording what each save writes
class FakeStorage implements RoomStorage {
  map = new Map<string, unknown>()
  puts: { keys: string[], entries: Record<string, unknown> }[] = []
  deletes: string[][] = []
  failMetaOnce = false
  failDeleteOnce = false
  listPrefixes: (string | undefined)[] = []
  gets: string[] = []

  async get<T>(key: string) {
    this.gets.push(key)
    return (this.map.has(key)
      ? clone(this.map.get(key))
      : undefined) as T | undefined
  }

  async put(entries: Record<string, unknown>) {
    if (this.failMetaOnce && 'meta' in entries) {
      this.failMetaOnce = false
      throw new Error('crash before meta')
    }
    this.puts.push({
      keys: Object.keys(entries),
      entries: clone(entries),
    })
    for (const [key, value] of Object.entries(entries)) this.map.set(key, clone(value))
  }

  async delete(keys: string[]) {
    if (this.failDeleteOnce) {
      this.failDeleteOnce = false
      throw new Error('crash after meta')
    }
    this.deletes.push([...keys])
    for (const key of keys) this.map.delete(key)
  }

  async list<T>(options?: { prefix?: string }) {
    this.listPrefixes.push(options?.prefix)
    const prefix = options?.prefix ?? ''
    const result = new Map<string, T>()
    for (const [key, value] of this.map)
      if (key.startsWith(prefix)) result.set(key, clone(value) as T)

    return result
  }
}

function room(): RoomState {
  const state = createRoom('abcd1234', HOST, 1_700_000_000_000)
  state.players[P1] = [CARD]
  state.players[P2] = [
    clone(CARD),
  ]
  state.previous = {
    [P2]: [
      clone(CARD),
    ],
  }
  state.prize = 10
  state.price = 0.5
  state.smirk = 'romana'
  return state
}

describe('storage format', () => {
  it('turns a state into meta, player and previous records, and rebuilds it identically', () => {
    const state = room()
    const records = roomRecords(state)
    expect([
      ...records.keys(),
    ].sort()).toEqual([
      `meta`,
      `p:0:${P1}`,
      `p:0:${P2}`,
      `prev:0:${P2}`,
    ].sort())
    expect(records.get('meta')).not.toHaveProperty('players')
    expect(records.get('meta')).not.toHaveProperty('previous')
    expect(rebuildRoom(records)).toEqual(state)
    expect(rebuildRoom(records)).not.toBe(state)
  })

  it('loads a new-format room from the records', async () => {
    const storage = new FakeStorage()
    const state = room()
    for (const [key, value] of roomRecords(state)) storage.map.set(key, value)
    expect(await loadRoom(storage)).toEqual(state)
  })

  it('loads an old single-key room, migrates it without deleting `state` and is idempotent', async () => {
    const storage = new FakeStorage()
    const state = room()
    storage.map.set('state', clone(state))
    expect(await loadRoom(storage)).toEqual(state)
    // New format written, old key kept for rollback
    expect(storage.map.has('state')).toBe(true)
    expect(storage.map.get('state')).toEqual(state)
    expect(storage.map.has('meta')).toBe(true)
    expect(storage.map.get(`p:0:${P1}`)).toEqual([CARD])
    expect(storage.map.has(`prev:0:${P2}`)).toBe(true)
    // Meta was written last
    expect(storage.puts.at(-1)!.keys).toEqual(['meta'])
    // Loading again uses meta and writes nothing
    const writes = storage.puts.length
    expect(await loadRoom(storage)).toEqual(state)
    expect(storage.puts.length).toBe(writes)
  })

  it('restarts an interrupted migration from the old `state` key', async () => {
    const storage = new FakeStorage()
    const state = room()
    storage.map.set('state', clone(state))
    storage.failMetaOnce = true
    await expect(loadRoom(storage)).rejects.toThrow('crash before meta')
    // Player keys may be there, but no meta yet, so the room still comes from the old key
    expect(storage.map.has('meta')).toBe(false)
    expect(storage.map.has('state')).toBe(true)
    // Next load repeats the conversion and completes it
    expect(await loadRoom(storage)).toEqual(state)
    expect(storage.map.has('meta')).toBe(true)
    expect(rebuildRoom([...storage.map])).toEqual(state)
    expect(storage.map.has('state')).toBe(true)
  })

  it('writes player and previous records in blocks and meta last when migrating 200 players', async () => {
    const storage = new FakeStorage()
    const state = createRoom('abcd1234', HOST)
    for (let i = 0; i < 200; i++) {
      const id = playerId(i)
      state.players[id] = [CARD]
      state.previous ??= {}
      state.previous[id] = [
        clone(CARD),
      ]
    }
    storage.map.set('state', clone(state))
    expect(await loadRoom(storage)).toEqual(state)
    expect(storage.puts.length).toBeGreaterThan(1)
    expect(storage.puts.every(p => p.keys.length <= 128)).toBe(true)
    expect(storage.puts.at(-1)!.keys).toEqual(['meta'])
    expect(storage.puts.slice(0, -1).flatMap(p => p.keys).every(k => k.startsWith('p:') || k.startsWith('prev:'))).toBe(true)
    expect(storage.map.has('state')).toBe(true)
    expect(rebuildRoom([...storage.map])).toEqual(state)
  })

  it('saves a draw by writing only the small meta record', async () => {
    const storage = new FakeStorage()
    const state = room()
    for (const [key, value] of roomRecords(state)) storage.map.set(key, value)
    state.extractions.push(4)
    state.drawn = 1
    await saveRoom(storage, state, { meta: true })
    expect(storage.puts).toHaveLength(1)
    expect(storage.puts[0]!.keys).toEqual(['meta'])
    expect(storage.deletes).toEqual([])
    expect(rebuildRoom([...storage.map])).toEqual(state)
  })

  it('saves a join by writing only that player key', async () => {
    const storage = new FakeStorage()
    const state = createRoom('abcd1234', HOST)
    for (const [key, value] of roomRecords(state)) storage.map.set(key, value)
    handle(state, {}, { type: 'join', player: P1, cards: 1 })
    await saveRoom(storage, state, {
      players: [P1],
    })
    expect(storage.puts).toHaveLength(1)
    expect(storage.puts[0]!.keys).toEqual([`p:0:${P1}`])
    expect(storage.deletes).toEqual([])
    expect(rebuildRoom([...storage.map])).toEqual(state)
  })

  it('saves a new round: meta, previous records, old player keys gone', async () => {
    const storage = new FakeStorage()
    const state = room()
    // Previous round leftovers in storage as well
    for (const [key, value] of roomRecords(state)) storage.map.set(key, value)
    state.previous = {
      [P2]: [
        clone(CARD),
      ],
    }
    state.extractions = []
    state.claims = []
    state.players = {}
    // Simulate the old previous keys not coming back
    await saveRoom(storage, state, { meta: true, round: true })
    expect([
      ...storage.map.keys(),
    ].sort()).toEqual([`meta`, `prev:1:${P2}`].sort())
    expect(storage.puts.at(-1)!.keys).toEqual(['meta'])
    expect(rebuildRoom([...storage.map])).toEqual(state)
  })

  it('deletes the previous key when a player rejoins after a round', async () => {
    const storage = new FakeStorage()
    const state = room()
    for (const [key, value] of roomRecords(state)) storage.map.set(key, value)
    state.players[P2] = state.previous![P2]!
    delete state.previous![P2]
    delete state.previous
    await saveRoom(storage, state, {
      players: [P2],
      moved: [P2],
    })
    expect(storage.map.has(`prev:0:${P2}`)).toBe(false)
    expect(storage.map.has(`p:0:${P2}`)).toBe(true)
    expect(storage.deletes.flat()).toEqual([`prev:0:${P2}`])
    expect(storage.puts.flatMap(p => p.keys)).toEqual([`p:0:${P2}`])
    expect(rebuildRoom([...storage.map])).toEqual(state)
  })

  it('saves a 200-player round in blocks of at most 128 keys, meta last, without rewriting current players', async () => {
    const storage = new FakeStorage()
    const state = createRoom('abcd1234', HOST)
    for (let i = 0; i < 200; i++) {
      const id = playerId(i)
      state.players[id] = [CARD]
    }
    for (const [key, value] of roomRecords(state)) storage.map.set(key, value)
    storage.puts = []
    storage.deletes = []
    state.previous = state.players
    state.players = {}
    await saveRoom(storage, state, { meta: true, round: true })
    expect(storage.puts.length).toBeGreaterThan(1)
    expect(storage.puts.every(p => p.keys.length <= 128)).toBe(true)
    expect(storage.deletes.every(keys => keys.length <= 128)).toBe(true)
    expect(storage.puts.at(-1)!.keys).toEqual(['meta'])
    expect([
      ...storage.map.keys(),
    ].filter(k => k.startsWith('p:'))).toEqual([])
    expect([
      ...storage.map.keys(),
    ].filter(k => k.startsWith('prev:'))).toHaveLength(200)
    expect(rebuildRoom([...storage.map])).toEqual(state)
  })

  it('keeps the old room loadable when a round crashes before meta, then completes on retry', async () => {
    const storage = new FakeStorage()
    const oldState = room()
    for (const [key, value] of roomRecords(oldState)) storage.map.set(key, value)

    const nextState = clone(oldState)
    nextState.previous = nextState.players
    nextState.players = {}
    nextState.extractions = []
    nextState.claims = []

    storage.failMetaOnce = true
    await expect(saveRoom(storage, nextState, { meta: true, round: true })).rejects.toThrow('crash before meta')
    expect(await loadRoom(storage)).toEqual(oldState)

    await saveRoom(storage, nextState, { meta: true, round: true })
    expect(await loadRoom(storage)).toEqual(nextState)
    expect(rebuildRoom([...storage.map])).toEqual(nextState)
  })

  it('lists only prefixed player and previous keys when saving a round', async () => {
    const storage = new FakeStorage()
    const state = room()
    for (const [key, value] of roomRecords(state)) storage.map.set(key, value)
    state.previous = state.players
    state.players = {}
    await saveRoom(storage, state, { meta: true, round: true })
    expect(storage.listPrefixes.length).toBeGreaterThan(0)
    expect(storage.listPrefixes.every(prefix => prefix && prefix !== '')).toBe(true)
  })

  it('ignores an orphan future-generation player key in a legacy room', async () => {
    const storage = new FakeStorage()
    const state = createRoom('abcd1234', HOST)
    for (let i = 0; i < 199; i++) {
      const id = playerId(i)
      state.players[id] = [CARD]
    }
    const records = roomRecords(state)
    const meta = {
      ...(records.get('meta') as Record<string, unknown>),
    }
    delete meta.generation
    storage.map.set('meta', meta)
    for (const [key, value] of records) {
      if (key === 'meta') continue
      storage.map.set(key.replace(/^p:0:/, 'p:'), value)
    }
    storage.map.set(`p:1:${P2}`, [CARD])

    const loaded = (await loadRoom(storage))!
    expect(Object.keys(loaded.players)).toHaveLength(199)
    expect(loaded.players[`1:${P2}`]).toBeUndefined()
    const outcome = handle(loaded, {}, { type: 'join', player: P2, cards: 1 })
    expect(outcome.reply[0]).toMatchObject({ type: 'state' })
    expect(loaded.players[P2]).toBeDefined()
  })

  it('keeps the saved round readable when cleanup fails after meta', async () => {
    const storage = new FakeStorage()
    const oldState = room()
    for (const [key, value] of roomRecords(oldState)) storage.map.set(key, value)
    const nextState = clone(oldState)
    nextState.previous = nextState.players
    nextState.players = {}
    nextState.extractions = []
    nextState.claims = []

    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    storage.failDeleteOnce = true
    await saveRoom(storage, nextState, { meta: true, round: true })
    error.mockRestore()
    expect(storage.map.get('meta')).toMatchObject({ generation: 1 })
    expect(await loadRoom(storage)).toEqual(nextState)
    expect(storage.map.has(`p:0:${P1}`)).toBe(true)
    expect(storage.map.has(`prev:0:${P2}`)).toBe(true)

    await saveRoom(storage, nextState, { meta: true, round: true })
    expect([
      ...storage.map.keys(),
    ].sort()).toEqual([
      'meta',
      `prev:2:${P1}`,
      `prev:2:${P2}`,
    ])
    expect(await loadRoom(storage)).toEqual(nextState)
  })

  it('does not read meta for a non-round save when the generation is passed in', async () => {
    const storage = new FakeStorage()
    const state = room()
    for (const [key, value] of roomRecords(state)) storage.map.set(key, value)
    storage.gets = []
    state.extractions.push(4)
    state.drawn = 1
    await saveRoom(storage, state, { meta: true }, 0)
    expect(storage.gets).toEqual([])
    expect(storage.puts).toHaveLength(1)
    expect(storage.puts[0]!.keys).toEqual(['meta'])
  })

  it('keeps a 200-player, 6-card room loadable and a draw to one small key', async () => {
    const storage = new FakeStorage()
    const state = createRoom('abcd1234', HOST)
    for (let i = 0; i < 200; i++) {
      const id = playerId(i)
      state.players[id] = Array.from({ length: 6 }, () => [...CARD])
    }
    for (const [key, value] of roomRecords(state)) storage.map.set(key, value)
    expect(await loadRoom(storage)).toEqual(state)
    storage.puts = []
    state.extractions.push(4)
    state.drawn = 1
    await saveRoom(storage, state, { meta: true })
    expect(storage.puts).toHaveLength(1)
    expect(storage.puts[0]!.keys).toEqual(['meta'])
    const bytes = new TextEncoder().encode(JSON.stringify(storage.puts[0]!.entries)).length
    expect(bytes).toBeLessThan(600)
    expect(storage.puts[0]!.entries.meta).not.toHaveProperty('players')
  })
})
