import type { RoomState } from '#server/room/core'
import { z } from 'zod'

// The subset of Durable Object storage the rooms use, so the format is testable with a fake Map.
export interface RoomStorage {
  get: <T>(key: string) => Promise<T | undefined>
  put: (entries: Record<string, unknown>) => Promise<void>
  delete: (keys: string[]) => Promise<unknown>
  list: <T>(options?: { prefix?: string }) => Promise<Map<string, T>>
}

// What changed in a message outcome, so only those keys are written
export interface RoomChanges {
  meta?: true
  // Player IDs whose current cartelle entry changed
  players?: string[]
  // Player IDs moved back from the previous round: their previous entry is deleted
  moved?: string[]
  // A new round: the next generation holds previous/current cartelle, and the old generation is cleared after meta
  round?: true
}

export const META_KEY = 'meta'
export const LEGACY_KEY = 'state'
const PLAYER_PREFIX = 'p:'
const PREVIOUS_PREFIX = 'prev:'
const playerId = z.uuid()
// Durable Object multi-key put/delete limits (128); keep a margin
export const WRITE_BATCH = 100

function playerPrefix(generation?: number) {
  return generation === undefined
    ? PLAYER_PREFIX
    : `${PLAYER_PREFIX}${generation}:`
}
function previousPrefix(generation?: number) {
  return generation === undefined
    ? PREVIOUS_PREFIX
    : `${PREVIOUS_PREFIX}${generation}:`
}
const playerKey = (id: string, generation?: number) => `${playerPrefix(generation)}${id}`
const previousKey = (id: string, generation?: number) => `${previousPrefix(generation)}${id}`

export type RoomMeta = Omit<RoomState, 'players' | 'previous'> & {
  // Missing in rooms written before generations: their keys have no generation prefix
  generation?: number
}

function metaOf(state: RoomState, generation?: number): RoomMeta {
  const meta: RoomMeta = {
    id: state.id,
    host: state.host,
    createdAt: state.createdAt,
    extractions: state.extractions,
    claims: state.claims,
  }
  if (generation !== undefined) meta.generation = generation
  if (state.drawn !== undefined) meta.drawn = state.drawn
  if (state.prize !== undefined) meta.prize = state.prize
  if (state.split !== undefined) meta.split = state.split
  if (state.price !== undefined) meta.price = state.price
  if (state.smirk !== undefined) meta.smirk = state.smirk
  return meta
}

function stateOf(meta: RoomMeta, players: Record<string, number[][]>, previous: Record<string, number[][]>): RoomState {
  const room: RoomMeta = { ...meta }
  delete room.generation
  const state: RoomState = { ...room, players }
  if (Object.keys(previous).length) state.previous = previous
  return state
}

// Every record of one generation for a whole state
export function roomRecords(state: RoomState, generation = 0): Map<string, unknown> {
  const records = new Map<string, unknown>()
  records.set(META_KEY, metaOf(state, generation))
  for (const [id, cards] of Object.entries(state.players)) records.set(playerKey(id, generation), cards)
  for (const [id, cards] of Object.entries(state.previous ?? {})) records.set(previousKey(id, generation), cards)
  return records
}

// Rebuild a state from the records of its meta generation; undefined when there is no meta record
export function rebuildRoom(records: Iterable<[string, unknown]>): RoomState | undefined {
  const entries = [...records]
  const meta = entries.find(([key]) => key === META_KEY)?.[1] as RoomMeta | undefined
  if (!meta) return undefined
  const currentPlayerPrefix = playerPrefix(meta.generation)
  const currentPreviousPrefix = previousPrefix(meta.generation)
  const players: Record<string, number[][]> = {}
  const previous: Record<string, number[][]> = {}
  for (const [key, value] of entries) {
    if (key.startsWith(currentPlayerPrefix)) players[key.slice(currentPlayerPrefix.length)] = value as number[][]
    else if (key.startsWith(currentPreviousPrefix)) previous[key.slice(currentPreviousPrefix.length)] = value as number[][]
  }
  return stateOf(meta, players, previous)
}

async function putBatches(storage: RoomStorage, entries: [string, unknown][]) {
  for (let i = 0; i < entries.length; i += WRITE_BATCH)
    await storage.put(Object.fromEntries(entries.slice(i, i + WRITE_BATCH)))
}

async function deleteBatches(storage: RoomStorage, keys: string[]) {
  for (let i = 0; i < keys.length; i += WRITE_BATCH)
    await storage.delete(keys.slice(i, i + WRITE_BATCH))
}

async function readGroup(storage: RoomStorage, prefix: string) {
  const records = await storage.list<number[][]>({ prefix })
  const group: Record<string, number[][]> = {}
  for (const [key, cards] of records) {
    const id = key.slice(prefix.length)
    if (playerId.safeParse(id).success) group[id] = cards
  }
  return group
}

async function deleteGroup(storage: RoomStorage, prefix: string) {
  const records = await storage.list<unknown>({ prefix })
  if (records.size) {
    await deleteBatches(storage, [
      ...records.keys(),
    ])
  }
}

// Write a whole room with meta last: a crash before meta leaves the old format/state authoritative
async function writeRoom(storage: RoomStorage, state: RoomState) {
  const records = roomRecords(state)
  const meta = records.get(META_KEY)
  const rest = [...records].filter(([key]) => key !== META_KEY)
  await putBatches(storage, rest)
  await storage.put({ [META_KEY]: meta })
}

export interface LoadedRoom {
  state: RoomState
  // Missing only for rooms written before generation keys
  generation?: number
}

// New format if `meta` exists, else convert the old single `state` key (never deleting it)
export async function loadRoomWithGeneration(storage: RoomStorage): Promise<LoadedRoom | undefined> {
  const meta = await storage.get<RoomMeta>(META_KEY)
  if (meta) {
    const players = await readGroup(storage, playerPrefix(meta.generation))
    const previous = await readGroup(storage, previousPrefix(meta.generation))
    return {
      state: stateOf(meta, players, previous),
      generation: meta.generation,
    }
  }
  const legacy = await storage.get<RoomState>(LEGACY_KEY)
  if (!legacy) return undefined
  await writeRoom(storage, legacy)
  return {
    state: legacy,
    generation: 0,
  }
}

export async function loadRoom(storage: RoomStorage): Promise<RoomState | undefined> {
  return (await loadRoomWithGeneration(storage))?.state
}

// Start a brand-new room
export async function initRoom(storage: RoomStorage, state: RoomState) {
  await writeRoom(storage, state)
}

// Write only what a message changed. A round writes a fresh generation, flips meta atomically, then clears the old one.
export async function saveRoom(
  storage: RoomStorage,
  state: RoomState,
  changes: RoomChanges,
  knownGeneration?: number | null,
): Promise<number | undefined> {
  const currentGeneration = knownGeneration === null
    ? undefined
    : knownGeneration ?? (await storage.get<RoomMeta>(META_KEY))?.generation

  if (changes.round) {
    const nextGeneration = (currentGeneration ?? 0) + 1
    const nextPlayerPrefix = playerPrefix(nextGeneration)
    const nextPreviousPrefix = previousPrefix(nextGeneration)
    // A previous interrupted attempt may have left records in the next generation; clear them before writing
    await deleteGroup(storage, nextPlayerPrefix)
    await deleteGroup(storage, nextPreviousPrefix)

    const puts: [string, unknown][] = []
    for (const [id, cards] of Object.entries(state.players)) {
      puts.push([
        playerKey(id, nextGeneration),
        cards,
      ])
    }
    for (const [id, cards] of Object.entries(state.previous ?? {})) {
      puts.push([
        previousKey(id, nextGeneration),
        cards,
      ])
    }
    await putBatches(storage, puts)
    await storage.put({
      [META_KEY]: metaOf(state, nextGeneration),
    })

    // Meta now points at the new generation; cleanup is best-effort so the saved round is not reported as failed
    try {
      for (const [prefix, currentPrefix] of [
        [PLAYER_PREFIX, nextPlayerPrefix],
        [PREVIOUS_PREFIX, nextPreviousPrefix],
      ] as const) {
        const stale = await storage.list<unknown>({ prefix })
        const keys = [
          ...stale.keys(),
        ].filter(key => !key.startsWith(currentPrefix))
        if (keys.length) await deleteBatches(storage, keys)
      }
    }
    catch (error) {
      console.error('Failed to clean up old room records', error)
    }
    return nextGeneration
  }

  const puts = new Map<string, unknown>()
  const deletes = new Set<string>()
  for (const id of changes.players ?? []) puts.set(playerKey(id, currentGeneration), state.players[id])
  for (const id of changes.moved ?? []) deletes.add(previousKey(id, currentGeneration))

  if (puts.size) await storage.put(Object.fromEntries(puts))
  if (deletes.size) await deleteBatches(storage, [...deletes])
  if (changes.meta) {
    await storage.put({
      [META_KEY]: metaOf(state, currentGeneration),
    })
  }
  return currentGeneration
}
