import type { Connection, RoomHost, RoomState } from '#server/room/core'
import type { ServerMessage } from '#shared/types/room'
import type { Prize } from '#shared/utils/claim'
import { describe, expect, it } from 'vitest'
import { createRoom, dispatch, handle, parseMessage } from '#server/room/core'

const HOST = '00000000-0000-4000-8000-000000000001'
const P1 = 'a1a1a1a1-0000-4000-8000-000000000002'
const P2 = 'b2b2b2b2-0000-4000-8000-000000000003'

// Same sample cartella as the home page; row 1 is 4 21 43 62 85
const CARD = [
  4, 0, 21, 0, 43, 0, 62, 0, 85,
  0, 13, 0, 37, 48, 0, 66, 0, 88,
  9, 0, 28, 0, 0, 58, 0, 74, 90,
]

function room(): RoomState {
  const state = createRoom('abcd1234', HOST)
  state.players[P1] = [CARD]
  state.players[P2] = [CARD]
  return state
}

describe('handle', () => {
  it('lets only the host set the prize, and tells everyone', () => {
    const state = room()
    expect(handle(state, { player: P1 }, { type: 'prize', total: 10 }).reply[0]).toEqual({ type: 'error', reason: 'forbidden' })
    expect(handle(state, { host: true }, { type: 'prize', total: 10 }).broadcast).toEqual([
      { type: 'prize', total: 10 },
    ])
    expect(handle(state, {}, { type: 'join', player: P1, cards: 1 }).reply[0]).toMatchObject({ type: 'state', prize: 10 })
  })

  it('passes the host\'s price per cartella on to the phones', () => {
    const state = room()
    expect(handle(state, { player: P1 }, { type: 'prize', total: 3, price: 0.5 }).reply[0]).toEqual({ type: 'error', reason: 'forbidden' })
    expect(handle(state, { host: true }, { type: 'prize', total: 3, price: 0.5 }).broadcast).toEqual([
      { type: 'prize', total: 3, price: 0.5 },
    ])
    expect(handle(state, {}, { type: 'join', player: P1, cards: 1 }).reply[0]).toMatchObject({ prize: 3, price: 0.5 })
    expect(parseMessage('{"type":"prize","total":3,"price":-1}')).toBeUndefined()
  })

  it('lets only the host pick the smorfia, and tells everyone', () => {
    const state = room()
    expect(handle(state, { player: P1 }, { type: 'smirk', smirk: 'romana' }).reply[0]).toEqual({ type: 'error', reason: 'forbidden' })
    expect(handle(state, { host: true }, { type: 'smirk', smirk: 'romana' }).broadcast).toEqual([
      { type: 'smirk', smirk: 'romana' },
    ])
    expect(handle(state, {}, { type: 'join', player: P1, cards: 1 }).reply[0]).toMatchObject({ smirk: 'romana' })
    expect(parseMessage('{"type":"smirk","smirk":"milanese"}')).toBeUndefined()
  })

  it('lets only the host draw', () => {
    const state = room()
    expect(handle(state, {}, { type: 'host', host: P1 }).reply[0]).toEqual({ type: 'error', reason: 'forbidden' })
    expect(handle(state, { player: P1 }, { type: 'draw' }).reply[0]).toEqual({ type: 'error', reason: 'forbidden' })
    expect(handle(state, {}, { type: 'host', host: HOST }).session).toEqual({ host: true })
    const out = handle(state, { host: true }, { type: 'draw' }, () => 0)
    expect(out.broadcast).toEqual([
      { type: 'draw', number: 1 },
    ])
    expect(state.extractions).toEqual([1])
  })

  it('never draws a number twice and stops at 90', () => {
    const state = room()
    for (let i = 0; i < 95; i++) handle(state, { host: true }, { type: 'draw' }, Math.random)
    expect(new Set(state.extractions).size).toBe(90)
  })

  it('deals cards once, and only redeals before the first draw', () => {
    const state = createRoom('abcd1234', HOST)
    const first = handle(state, {}, { type: 'join', player: P1, cards: 2 })
    expect(first.reply[0]).toMatchObject({ type: 'state', cards: state.players[P1] })
    expect(state.players[P1]).toHaveLength(2)
    const again = handle(state, {}, { type: 'join', player: P1, cards: 2 })
    expect(again.changed).toBeUndefined()
    handle(state, {}, { type: 'join', player: P1, cards: 3 })
    expect(state.players[P1]).toHaveLength(3)
    state.extractions.push(5)
    handle(state, {}, { type: 'join', player: P1, cards: 1 })
    expect(state.players[P1]).toHaveLength(3)
  })

  it('refuses to join as another player from a socket already bound to a player', () => {
    const state = createRoom('abcd1234', HOST)
    handle(state, {}, { type: 'join', player: P1, cards: 1 })
    const out = handle(state, { player: P1 }, { type: 'join', player: P2, cards: 1 })
    expect(out.reply).toEqual([
      { type: 'error', reason: 'forbidden' },
    ])
    expect(out.session).toBeUndefined()
    expect(out.changed).toBeUndefined()
    expect(state.players[P2]).toBeUndefined()
    expect(Object.keys(state.players)).toEqual([P1])
    expect(handle(state, { player: P1 }, { type: 'join', player: P1, cards: 1 }).reply[0]).toMatchObject({ type: 'state' })
  })

  it('lists players by short ID and cartelle, never by full player ID', () => {
    const state = createRoom('abcd1234', HOST)
    expect(handle(state, {}, { type: 'join', player: P1, cards: 2 }).broadcast).toEqual([
      {
        type: 'players',
        players: [
          { id: 'a1a1a1', cards: 2 },
        ],
      },
    ])
    expect(handle(state, {}, { type: 'join', player: P1, cards: 2 }).broadcast).toEqual([])
    handle(state, {}, { type: 'join', player: P2, cards: 1 })
    const host = handle(state, {}, { type: 'host', host: HOST })
    expect(host.reply[0]).toMatchObject({
      players: [
        { id: 'a1a1a1', cards: 2 },
        { id: 'b2b2b2', cards: 1 },
      ],
    })
    expect(JSON.stringify(host)).not.toContain(P1)
  })

  it('checks claims against the dealt card and shares a prize won on the same draw', () => {
    const state = room()
    const claim = (player: string) => handle(state, { player }, {
      type: 'claim',
      card: 0,
      prize: 'ambo',
    })
    expect(claim(P1).reply[0]).toEqual({
      type: 'claim',
      prize: 'ambo',
      ok: false,
      reason: 'invalid',
    })
    state.extractions.push(21, 43)
    expect(claim(P1).reply[0]).toEqual({ type: 'claim', prize: 'ambo', ok: true })
    expect(claim(P2).broadcast[0]).toEqual({
      type: 'winners',
      winners: [
        {
          prize: 'ambo',
          player: 'a1a1a1',
          draw: 2,
          since: 2,
        },
        {
          prize: 'ambo',
          player: 'b2b2b2',
          draw: 2,
          since: 2,
        },
      ],
    })
    expect(handle(state, { player: P1 }, {
      type: 'claim',
      card: 1,
      prize: 'ambo',
    }).reply[0]).toMatchObject({ ok: false, reason: 'invalid' })
  })

  it('lets the host claim on the tabellone, which ties with players on the same draw', () => {
    const state = room()
    const claim = (session: { host?: boolean, player?: string }, card: number) => handle(state, session, {
      type: 'claim',
      card,
      prize: 'ambo',
    })
    // The tabellone's first cartella has rows 1-5, 11-15 and 21-25: 22 and 4 fall in different rows
    state.extractions.push(22, 4)
    expect(claim({ host: true }, 0).reply[0]).toMatchObject({ ok: false, reason: 'invalid' })
    // 21 completes P1's ambo (4 21) and the tabellone's (21 22) on the same draw
    state.extractions.push(21)
    expect(claim({ player: P1 }, 0).reply[0]).toMatchObject({ ok: true })
    expect(claim({}, 0).reply[0]).toMatchObject({ ok: false, reason: 'invalid' })
    expect(claim({ host: true }, 0).broadcast[0]).toMatchObject({
      winners: [
        { prize: 'ambo', player: 'a1a1a1' },
        {
          prize: 'ambo',
          player: 'Tabellone',
          draw: 3,
          since: 3,
        },
      ],
    })
  })

  it('closes a prize, and the smaller ones, after the draw it was won on', () => {
    const state = room()
    state.extractions.push(4, 21, 43)
    handle(state, { player: P1 }, {
      type: 'claim',
      card: 0,
      prize: 'terna',
    })
    state.extractions.push(62)
    expect(handle(state, { player: P2 }, {
      type: 'claim',
      card: 0,
      prize: 'ambo',
    }).reply[0]).toMatchObject({ ok: false, reason: 'closed' })
    expect(handle(state, { player: P2 }, {
      type: 'claim',
      card: 0,
      prize: 'quaterna',
    }).reply[0]).toMatchObject({ ok: true })
  })

  it('keeps a late claim from letting numbers drawn since then share the prize', () => {
    // Row 1 has 43 and 50 but not 21: an ambo only with the third number
    const later = [
      1, 0, 0, 0, 43, 50, 61, 71, 0,
      0, 12, 0, 35, 0, 0, 67, 0, 89,
      7, 0, 29, 0, 0, 57, 0, 75, 86,
    ]
    const claim = (state: RoomState, player: string) => handle(state, { player }, {
      type: 'claim',
      card: 0,
      prize: 'ambo',
    }).reply[0]
    const state = room()
    state.players[P2] = [later]
    // P1 had the ambo after 2 draws but claims it after the third, the draw that gives P2 theirs
    state.extractions.push(21, 43, 50)
    expect(claim(state, P1)).toMatchObject({ ok: true })
    expect(claim(state, P2)).toMatchObject({ ok: false, reason: 'closed' })
    // The other way round, the cartella that earned it first may still share it on the same draw
    const other = room()
    other.players[P2] = [later]
    other.extractions.push(21, 43, 50)
    expect(claim(other, P2)).toMatchObject({ ok: true })
    expect(claim(other, P1)).toMatchObject({ ok: true })
  })

  it('starts a new round: no draws or prizes, the same cartelle back to whoever rejoins', () => {
    const state = room()
    state.extractions.push(21, 43)
    handle(state, { player: P1 }, {
      type: 'claim',
      card: 0,
      prize: 'ambo',
    })
    expect(handle(state, { player: P1 }, { type: 'round' }).reply[0]).toEqual({ type: 'error', reason: 'forbidden' })
    expect(handle(state, { host: true }, { type: 'round' }).broadcast).toEqual([
      { type: 'round' },
    ])
    expect(state).toMatchObject({
      extractions: [],
      claims: [],
      players: {},
    })
    const rejoin = handle(state, {}, { type: 'join', player: P1, cards: 1 })
    expect(rejoin.reply[0]).toMatchObject({
      winners: [],
      cards: [CARD],
      players: [
        { id: 'a1a1a1', cards: 1 },
      ],
    })
  })

  it('keeps the cartelle a player has when they join asking for another number', () => {
    const state = room()
    handle(state, {}, { type: 'join', player: P1, cards: 3 })
    expect(state.players[P1]).toHaveLength(3)
    expect(state.players[P1]![0]).toEqual(CARD)
    handle(state, {}, { type: 'join', player: P1, cards: 2 })
    expect(state.players[P1]).toHaveLength(2)
    expect(state.players[P1]![0]).toEqual(CARD)
    // A rejoin after a round asking for more keeps last round's too
    handle(state, { host: true }, { type: 'round' })
    handle(state, {}, { type: 'join', player: P2, cards: 2 })
    expect(state.players[P2]![0]).toEqual(CARD)
  })

  it('swaps or adds one cartella on request, only before the first draw', () => {
    const state = room()
    handle(state, {}, { type: 'join', player: P1, cards: 2 })
    const second = state.players[P1]![1]
    expect(handle(state, { player: P1 }, { type: 'deal', card: 0 }).changed).toEqual({
      players: [P1],
    })
    expect(state.players[P1]![0]).not.toEqual(CARD)
    expect(state.players[P1]![1]).toBe(second)
    expect(handle(state, { player: P1 }, { type: 'deal', card: 2 }).broadcast).toEqual([
      {
        type: 'players',
        players: [
          { id: 'a1a1a1', cards: 3 },
          { id: 'b2b2b2', cards: 1 },
        ],
      },
    ])
    const ignored = { reply: [], broadcast: [] }
    // No gaps, no deal without a join
    expect(handle(state, { player: P1 }, { type: 'deal', card: 4 })).toEqual(ignored)
    expect(handle(state, {}, { type: 'deal', card: 0 })).toEqual(ignored)
    state.extractions.push(21)
    expect(handle(state, { player: P1 }, { type: 'deal', card: 0 })).toEqual(ignored)
    expect(state.players[P1]).toHaveLength(3)
  })

  it('removes one cartella before the first draw, never the last one', () => {
    const state = room()
    handle(state, {}, { type: 'join', player: P1, cards: 3 })
    const [, second, third] = state.players[P1]!
    const ignored = { reply: [], broadcast: [] }
    expect(handle(state, { player: P1 }, { type: 'deal', card: 3, remove: true })).toEqual(ignored)
    expect(handle(state, { player: P1 }, { type: 'deal', card: 0, remove: true }).broadcast).toEqual([
      {
        type: 'players',
        players: [
          { id: 'a1a1a1', cards: 2 },
          { id: 'b2b2b2', cards: 1 },
        ],
      },
    ])
    expect(state.players[P1]).toEqual([second, third])
    handle(state, { player: P1 }, { type: 'deal', card: 1, remove: true })
    expect(handle(state, { player: P1 }, { type: 'deal', card: 0, remove: true })).toEqual(ignored)
    expect(state.players[P1]).toEqual([second])
    handle(state, {}, { type: 'join', player: P1, cards: 1 })
    state.players[P1]!.push(CARD)
    state.extractions.push(21)
    expect(handle(state, { player: P1 }, { type: 'deal', card: 0, remove: true })).toEqual(ignored)
  })

  it('rejects prizes not played, and tombolino before the tombola or for its winner', () => {
    const state = room()
    const all = CARD.filter(n => n !== 0)
    const claim = (player: string, prize: Prize) => handle(state, { player }, {
      type: 'claim',
      card: 0,
      prize,
    }).reply[0]
    handle(state, { host: true }, {
      type: 'prize',
      total: 10,
      split: {
        ambo: 0,
        terna: 10,
        quaterna: 10,
        cinquina: 20,
        tombola: 40,
        tombolino: 20,
      },
    })
    state.extractions.push(21, 43)
    expect(claim(P1, 'ambo')).toMatchObject({ ok: false, reason: 'invalid' })
    state.extractions = [...all]
    expect(claim(P1, 'tombolino')).toMatchObject({ ok: false, reason: 'invalid' })
    expect(claim(P1, 'tombola')).toMatchObject({ ok: true })
    state.extractions.push(1)
    expect(claim(P1, 'tombolino')).toMatchObject({ ok: false, reason: 'invalid' })
    expect(claim(P2, 'tombolino')).toMatchObject({ ok: true })
  })

  it('rejects malformed messages', () => {
    expect(parseMessage('{"type":"draw"}')).toEqual({ type: 'draw' })
    expect(parseMessage('{"type":"join","player":"x","cards":2}')).toBeUndefined()
    expect(parseMessage('{"type":"claim","card":9,"prize":"ambo"}')).toBeUndefined()
    expect(parseMessage('ping')).toBeUndefined()
  })
})

describe('dispatch', () => {
  function fake(state: RoomState | undefined) {
    const sent: Record<string, ServerMessage[]> = { a: [], b: [] }
    const conns: Connection[] = ['a', 'b'].map(id => ({
      session: {},
      setSession(s) { this.session = s },
      send: m => sent[id]!.push(m),
    }))
    const calls: string[] = []
    const host: RoomHost = {
      state,
      connections: () => conns,
      save: async () => void calls.push('save'),
      clear: async () => void calls.push('clear'),
      stats: async () => {
        calls.push('stats')
        throw new Error('D1 down')
      },
    }
    return { host, conns, sent, calls }
  }

  it('saves and broadcasts a draw, and writes stats only at close, even if stats fail', async () => {
    const { host, conns, sent, calls } = fake(room())
    await dispatch(host, conns[0]!, JSON.stringify({ type: 'host', host: HOST }))
    await dispatch(host, conns[0]!, '{"type":"draw"}')
    expect(calls).toEqual(['save'])
    expect(sent.b).toHaveLength(1)
    await dispatch(host, conns[0]!, '{"type":"close"}')
    expect(calls).toEqual(['save', 'stats', 'clear'])
    expect(sent.b!.at(-1)).toEqual({ type: 'closed' })
  })

  it('still writes stats for a game closed right after a new round', async () => {
    const { host, conns, calls } = fake(room())
    await dispatch(host, conns[0]!, JSON.stringify({ type: 'host', host: HOST }))
    await dispatch(host, conns[0]!, '{"type":"draw"}')
    await dispatch(host, conns[0]!, '{"type":"draw"}')
    await dispatch(host, conns[0]!, '{"type":"round"}')
    await dispatch(host, conns[0]!, '{"type":"close"}')
    expect(host.state?.drawn).toBe(2)
    expect(calls).toContain('stats')
  })

  it('skips stats for a game closed before any draw', async () => {
    const { host, conns, calls } = fake(room())
    await dispatch(host, conns[0]!, JSON.stringify({ type: 'host', host: HOST }))
    await dispatch(host, conns[0]!, '{"type":"close"}')
    expect(calls).toEqual(['clear'])
  })

  it('tells a socket when the game does not exist', async () => {
    const { host, conns, sent } = fake(undefined)
    await dispatch(host, conns[0]!, JSON.stringify({ type: 'join', player: P1, cards: 1 }))
    expect(sent.a).toEqual([
      { type: 'error', reason: 'not-found' },
    ])
  })
})

describe('handle changes (characterization)', () => {
  it('reports only the keys each message changes', () => {
    const state = createRoom('abcd1234', HOST)
    // Bindings do not change the room
    expect(handle(state, {}, { type: 'host', host: P1 }).changed).toBeUndefined()
    expect(handle(state, {}, { type: 'host', host: HOST }).changed).toBeUndefined()
    // Joining deals once, then the same request is not a change
    expect(handle(state, {}, { type: 'join', player: P1, cards: 1 }).changed).toEqual({
      players: [P1],
    })
    expect(handle(state, {}, { type: 'join', player: P1, cards: 1 }).changed).toBeUndefined()
    // Changing the number of cartelle before the first draw rewrites that player
    expect(handle(state, {}, { type: 'join', player: P1, cards: 2 }).changed).toEqual({
      players: [P1],
    })
    // Swapping or removing a cartella rewrites that player
    expect(handle(state, { player: P1 }, { type: 'deal', card: 0 }).changed).toEqual({
      players: [P1],
    })
    expect(handle(state, { player: P1 }, { type: 'deal', card: 1, remove: true }).changed).toEqual({
      players: [P1],
    })
    // Ignored or forbidden messages are not changes
    expect(handle(state, { player: P1 }, { type: 'deal', card: 5 }).changed).toBeUndefined()
    expect(handle(state, { player: P1 }, { type: 'draw' }).changed).toBeUndefined()
    expect(handle(state, { host: true }, { type: 'host', host: HOST }).changed).toBeUndefined()
    // A draw rewrites only the room metadata, but a rejoin started before it is not a change
    expect(handle(state, { host: true }, { type: 'draw' }, () => 0).changed).toEqual({ meta: true })
    expect(handle(state, {}, { type: 'join', player: P1, cards: 2 }).changed).toBeUndefined()
    // Host settings are metadata changes
    expect(handle(state, { host: true }, { type: 'prize', total: 10, price: 0.5 }).changed).toEqual({ meta: true })
    expect(handle(state, { host: true }, { type: 'smirk', smirk: 'romana' }).changed).toEqual({ meta: true })
    // Invalid and repeated claims are not changes
    expect(handle(state, { player: P1 }, { type: 'claim', card: 0, prize: 'ambo' }).changed).toBeUndefined()
    state.players[P1] = [CARD]
    state.extractions.push(4, 21)
    expect(handle(state, { player: P1 }, { type: 'claim', card: 0, prize: 'ambo' }).changed).toEqual({ meta: true })
    expect(handle(state, { player: P1 }, { type: 'claim', card: 0, prize: 'ambo' }).changed).toBeUndefined()
    // A new round rewrites metadata and moves players to previous
    expect(handle(state, { player: P1 }, { type: 'round' }).changed).toBeUndefined()
    expect(handle(state, { host: true }, { type: 'round' }).changed).toEqual({ meta: true, round: true })
    // Closing is not a save; it clears the room
    const closing = handle(state, { host: true }, { type: 'close' })
    expect(closing.changed).toBeUndefined()
    expect(closing.end).toBe(true)
  })

  it('draws nothing once all 90 numbers are out', () => {
    const state = createRoom('abcd1234', HOST)
    state.extractions = Array.from({ length: 90 }, (_, i) => i + 1)
    expect(handle(state, { host: true }, { type: 'draw' }).changed).toBeUndefined()
  })

  it('keeps last round\'s cartelle and settings across a round and rejoin', () => {
    const state = createRoom('abcd1234', HOST)
    handle(state, {}, { type: 'join', player: P1, cards: 2 })
    const dealt = structuredClone(state.players[P1])
    handle(state, { host: true }, {
      type: 'prize',
      total: 10,
      split: {
        ambo: 0,
        terna: 10,
        quaterna: 10,
        cinquina: 20,
        tombola: 40,
        tombolino: 20,
      },
      price: 0.5,
    })
    handle(state, { host: true }, { type: 'smirk', smirk: 'romana' })
    handle(state, { host: true }, { type: 'round' })
    expect(state.players).toEqual({})
    expect(state.previous?.[P1]).toEqual(dealt)
    handle(state, {}, { type: 'join', player: P1, cards: 2 })
    expect(state.players[P1]).toEqual(dealt)
    // Rejoining moves the cartelle out of previous instead of copying them
    expect(state.previous).toBeUndefined()
    // JSON roundtrip preserves the whole state
    expect(JSON.parse(JSON.stringify(state))).toEqual(state)
    // Settings survive the round
    expect(state).toMatchObject({ prize: 10, price: 0.5, smirk: 'romana' })
  })

  it('moves last round\'s cartelle out of previous, and a second round starts clean', () => {
    const state = createRoom('abcd1234', HOST)
    handle(state, {}, { type: 'join', player: P1, cards: 2 })
    handle(state, {}, { type: 'join', player: P2, cards: 1 })
    const p1Cards = structuredClone(state.players[P1])
    const p2Cards = structuredClone(state.players[P2])
    handle(state, { host: true }, { type: 'round' })
    expect(state.previous).toEqual({ [P1]: p1Cards, [P2]: p2Cards })
    // One rejoin moves only that player and leaves the other in previous
    const rejoin = handle(state, {}, { type: 'join', player: P1, cards: 2 })
    expect(rejoin.changed).toEqual({
      players: [P1],
      moved: [P1],
    })
    expect(state.players[P1]).toEqual(p1Cards)
    expect(state.previous).toEqual({ [P2]: p2Cards })
    // A second round moves current players to previous and drops those who did not rejoin
    handle(state, { host: true }, { type: 'round' })
    expect(state.previous).toEqual({ [P1]: p1Cards })
    expect(state.players).toEqual({})
    const again = handle(state, {}, { type: 'join', player: P1, cards: 2 })
    expect(again.reply[0]).toMatchObject({ type: 'state', cards: p1Cards })
    expect(state.previous).toBeUndefined()
    // Cards from previous are never handed to a player who was not in the current round
    handle(state, {}, { type: 'join', player: P2, cards: 1 })
    expect(state.players[P2]).toHaveLength(1)
    expect(state.players[P2]).not.toEqual(p2Cards)
  })

  it('still claims prizes after a round and rejoin', () => {
    const state = createRoom('abcd1234', HOST)
    // Rig the dealt cartella to the sample so the winning rows are known
    handle(state, {}, { type: 'join', player: P1, cards: 1 })
    state.players[P1] = [CARD]
    handle(state, { host: true }, { type: 'round' })
    handle(state, {}, { type: 'join', player: P1, cards: 1 })
    expect(state.players[P1]).toEqual([CARD])
    handle(state, { host: true }, { type: 'prize', total: 10 })
    state.extractions.push(4, 21)
    expect(handle(state, { player: P1 }, { type: 'claim', card: 0, prize: 'ambo' })).toMatchObject({
      reply: [
        { type: 'claim', prize: 'ambo', ok: true },
      ],
      changed: { meta: true },
    })
    const again = handle(state, { player: P1 }, { type: 'claim', card: 0, prize: 'ambo' })
    expect(again.reply).toEqual([
      { type: 'claim', prize: 'ambo', ok: true },
    ])
    expect(again.changed).toBeUndefined()
  })
})
