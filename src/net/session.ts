/**
 * Host-authoritative match session over P2PTransport.
 * Host runs the sim and sends true delta snapshots; clients send inputs / optional worldcmds
 * and smoothly interpolate snapshots at 60 FPS.
 */

import { commandFromTuple, commandToTuple } from '../sim/commands';
import { MAP_H, MAP_W } from '../sim/constants';
import { wrapCoord, wrapDelta1 } from '../sim/wrap';
import { decodeCommand, encodeCommand } from '../sim/powers/worldCmd';
import {
  createWorld,
  queueWorldCmd,
  stepWorld,
  type RemoteHumanInput,
} from '../sim/sim';
import type { DifficultyId, FactionId, GameModeId, UnitCommand, WorldCmd, WorldState } from '../sim/types';
import { applyDelta, applySnapshot, worldFromSnapshot } from './apply';
import { ClientInterpolator } from './clientInterp';
import { LOBBY_MS, NET, ROOM_CAPACITY, makeRoomCode, normalizeRoomCode } from './config';
import {
  PROTOCOL_VERSION,
  eventsExtrasFields,
  modeTreatyFields,
  eventToTuple,
  projectileToTuple,
  unitToTuple,
  worldToSnapshot,
  type DeltaMsg,
  type FactionTuple,
  type InputMsg,
  type LobbyMsg,
  type NetEventTuple,
  type NetMessage,
  type StartMsg,
  type UnitTuple,
} from './protocol';
import { P2PTransport } from './p2pTransport';
import type { TransportPeer } from './transport';

export type MatchMode = 'solo' | 'host' | 'join' | 'quick';

export interface Seat {
  peerId: string;
  name: string;
  faction: FactionId;
  ready: boolean;
  controlId: number;
  lastCmd: UnitCommand | null;
  lastInputAt: number;
  ai: boolean;
}

export interface SessionStatus {
  mode: MatchMode;
  phase: 'idle' | 'lobby' | 'playing' | 'closed';
  room: string;
  isHost: boolean;
  cheats: boolean;
  /** Host setting: put every human player on the same team (Navy 1) against AI. */
  allHumansOneTeam: boolean;
  /** Game mode the host picked for this room. */
  gameMode: GameModeId;
  seats: Seat[];
  rttMs: number;
  path: 'direct' | 'relay' | 'none';
  localFaction: FactionId;
  error?: string;
}

export interface SessionHandlers {
  onStatus?: (s: SessionStatus) => void;
  onWorld?: (world: WorldState) => void;
  onStart?: (world: WorldState) => void;
  onError?: (message: string) => void;
}

const CHEAT_KINDS = new Set<WorldCmd['k']>([
  'god',
  'angel',
  'ghost',
  'friendly',
  'speed',
  'size',
  'guns',
  'weather',
  'wind',
  'freeze',
  'fleet',
  'magnet',
  'mines',
  'minesClear',
  'nuke',
  'boss',
  'icbm',
  'tp',
  'tpLeader',
  'tpHere',
  'tpHereNamed',
  'swap',
  'swapNamed',
  'autodrive',
  'allGod',
  'allAutodrive',
  'allNuke',
]);

function hasEdgeAction(cmd: UnitCommand): boolean {
  return Boolean(cmd.jumpNext || cmd.jumpPrev || cmd.jumpId > 0 || cmd.interact || cmd.seeker);
}

interface SentUnit {
  tuple: UnitTuple;
  time: number;
}

function tupleChanged(prev: SentUnit | undefined, b: UnitTuple, nowTime: number): boolean {
  if (!prev) return true;
  const a = prev.tuple;
  if (
    a[1] !== b[1] ||
    a[2] !== b[2] ||
    a[9] !== b[9] ||
    a[10] !== b[10] ||
    a[13] !== b[13] ||
    a[14] !== b[14] ||
    a[15] !== b[15] ||
    a[16] !== b[16] ||
    a[17] !== b[17] ||
    (a[18] ?? 0) !== (b[18] ?? 0) ||
    (a[19] ?? 0) !== (b[19] ?? 0) ||
    (a[20] ?? 0) !== (b[20] ?? 0) ||
    (a[21] ?? 0) !== (b[21] ?? 0) ||
    (a[22] ?? 0) !== (b[22] ?? 0)
  ) {
    return true;
  }
  const moving = a[5] !== 0 || a[6] !== 0 || b[5] !== 0 || b[6] !== 0;
  const dt = Math.max(0, nowTime - prev.time);
  // Stagger periodic heartbeats for moving units so all units never burst on the same tick;
  // stationary units (like island garrisons) only resend when their state actually changes.
  if (moving && dt >= 1.2 + (b[0] % 10) * 0.14) return true;
  const ex = wrapCoord(a[3] + a[5] * dt, MAP_W);
  const ey = wrapCoord(a[4] + a[6] * dt, MAP_H);
  if (
    Math.abs(wrapDelta1(b[3] - ex, MAP_W)) >= 3.5 ||
    Math.abs(wrapDelta1(b[4] - ey, MAP_H)) >= 3.5 ||
    Math.abs(a[5] - b[5]) >= 4 ||
    Math.abs(a[6] - b[6]) >= 4 ||
    Math.abs(a[7] - b[7]) >= 8 ||
    Math.abs(a[8] - b[8]) >= 10 ||
    Math.abs(a[12] - b[12]) >= 80
  ) {
    return true;
  }
  return false;
}

export class MatchSession {
  private transport: P2PTransport | null = null;
  private handlers: SessionHandlers;
  private mode: MatchMode = 'solo';
  private phase: SessionStatus['phase'] = 'idle';
  private room = '';
  private isHost = false;
  private cheats = false;
  private allHumansOneTeam = false;
  private gameMode: GameModeId = 'standard';
  private seats = new Map<string, Seat>();
  private localName = 'Commander';
  private localFaction: FactionId = 0;
  private world: WorldState | null = null;
  private difficulty: DifficultyId = 'fleet';
  private seed = 0;
  private startsAt = 0;
  private lobbyTimer = 0;
  private lastSnapAt = 0;
  private lastFullAt = 0;
  private deltaSeq = 0;
  private lastSentUnits = new Map<number, SentUnit>();
  private sentProjIds = new Set<number>();
  private lastSentOwnership: number[] = [];
  private lastSentControls = '';
  private lastSentModeTreaty = '';
  private lastSentExtras = '';
  private lastSentPhase = '';
  private lastHumanLabelSig = '';
  private prevPosScratch = new Map<number, [number, number, number, number]>();
  private updatedIdsScratch = new Set<number>();
  private pendingEvents: NetEventTuple[] = [];
  private pendingWorldCmds: Array<{ peerId: string; unitId: number; cmd: WorldCmd }> = [];
  private lastInputSentAt = 0;
  private lastInputTuple = '';
  private interp = new ClientInterpolator();

  constructor(handlers: SessionHandlers = {}) {
    this.handlers = handlers;
  }

  get status(): SessionStatus {
    return {
      mode: this.mode,
      phase: this.phase,
      room: this.room,
      isHost: this.isHost,
      cheats: this.cheats,
      allHumansOneTeam: this.allHumansOneTeam,
      gameMode: this.gameMode,
      seats: [...this.seats.values()],
      rttMs: this.transport?.rttMs ?? 0,
      path: this.transport?.connectionPath ?? 'none',
      localFaction: this.localFaction,
    };
  }

  getWorld(): WorldState | null {
    return this.world;
  }

  async host(name: string, difficulty: DifficultyId = 'fleet'): Promise<string> {
    await this.close();
    this.mode = 'host';
    this.isHost = true;
    this.localName = name.slice(0, 24) || 'Commander';
    this.difficulty = difficulty;
    this.room = makeRoomCode();
    this.cheats = false;
    this.allHumansOneTeam = false;
    this.transport = new P2PTransport({
      role: 'host',
      name: this.localName,
      handlers: this.transportHandlers(),
    });
    await this.transport.connect(this.room);
    this.seats.set(this.transport.id, {
      peerId: this.transport.id,
      name: this.localName,
      faction: 0,
      ready: true,
      controlId: 0,
      lastCmd: null,
      lastInputAt: 0,
      ai: false,
    });
    this.localFaction = 0;
    this.phase = 'lobby';
    this.startsAt = Date.now() + LOBBY_MS;
    this.emitStatus();
    this.broadcastLobby();
    this.lobbyTimer = window.setInterval(() => this.tickLobby(), 1000);
    return this.room;
  }

  async join(code: string, name: string): Promise<void> {
    await this.close();
    this.mode = 'join';
    this.isHost = false;
    this.localName = name.slice(0, 24) || 'Commander';
    this.room = normalizeRoomCode(code);
    this.transport = new P2PTransport({
      role: 'client',
      name: this.localName,
      handlers: this.transportHandlers(),
    });
    await this.transport.connect(this.room);
    this.seats.set(this.transport.id, {
      peerId: this.transport.id,
      name: this.localName,
      faction: 0,
      ready: false,
      controlId: 0,
      lastCmd: null,
      lastInputAt: 0,
      ai: false,
    });
    this.phase = 'lobby';
    this.emitStatus();
  }

  /** Join a shared quick-match pool room, or host it if empty. */
  async quickMatch(name: string, difficulty: DifficultyId = 'fleet'): Promise<string> {
    const pool = ((Date.now() / 60_000) | 0) % 12;
    const room = `QM${pool}`;
    try {
      await this.join(room, name);
      await delay(900);
      if (this.transport && this.transport.getPeers().length === 0) {
        await this.close();
        return this.hostAsQuick(room, name, difficulty);
      }
      this.mode = 'quick';
      return this.room;
    } catch {
      return this.hostAsQuick(room, name, difficulty);
    }
  }

  private async hostAsQuick(
    room: string,
    name: string,
    difficulty: DifficultyId,
  ): Promise<string> {
    await this.close();
    this.mode = 'quick';
    this.isHost = true;
    this.localName = name.slice(0, 24) || 'Commander';
    this.difficulty = difficulty;
    this.room = room;
    this.cheats = false;
    this.allHumansOneTeam = false;
    this.transport = new P2PTransport({
      role: 'host',
      name: this.localName,
      handlers: this.transportHandlers(),
    });
    await this.transport.connect(this.room);
    this.seats.set(this.transport.id, {
      peerId: this.transport.id,
      name: this.localName,
      faction: 0,
      ready: true,
      controlId: 0,
      lastCmd: null,
      lastInputAt: 0,
      ai: false,
    });
    this.localFaction = 0;
    this.phase = 'lobby';
    this.startsAt = Date.now() + Math.min(LOBBY_MS, 20_000);
    this.emitStatus();
    this.broadcastLobby();
    this.lobbyTimer = window.setInterval(() => this.tickLobby(), 1000);
    return this.room;
  }

  setReady(ready: boolean): void {
    const me = this.transport && this.seats.get(this.transport.id);
    if (!me) return;
    me.ready = ready;
    this.transport?.broadcast(
      {
        v: PROTOCOL_VERSION,
        kind: 'ready',
        peerId: me.peerId,
        ready,
      },
      { reliable: true },
    );
    if (this.isHost) this.broadcastLobby();
    this.emitStatus();
  }

  setCheats(enabled: boolean): void {
    if (!this.isHost) return;
    this.cheats = enabled;
    this.transport?.broadcast({ v: PROTOCOL_VERSION, kind: 'cheats', enabled }, { reliable: true });
    this.broadcastLobby();
    this.emitStatus();
  }

  setGameMode(mode: GameModeId): void {
    if (!this.isHost) return;
    this.gameMode = mode;
    this.transport?.broadcast(
      { v: PROTOCOL_VERSION, kind: 'gameMode', mode },
      { reliable: true },
    );
    this.broadcastLobby();
    this.emitStatus();
  }

  setAllHumansOneTeam(enabled: boolean): void {
    if (!this.isHost) return;
    this.allHumansOneTeam = enabled;
    this.transport?.broadcast(
      { v: PROTOCOL_VERSION, kind: 'teamMode', allHumansOneTeam: enabled },
      { reliable: true },
    );
    this.broadcastLobby();
    this.emitStatus();
  }

  startMatch(): void {
    if (!this.isHost || this.phase === 'playing') return;
    this.beginPlaying();
  }

  private tickLobby(): void {
    if (!this.isHost || this.phase !== 'lobby') return;
    this.broadcastLobby();
    if (Date.now() >= this.startsAt) this.beginPlaying();
  }

  private peerControlsMap(): Record<string, number> {
    const map: Record<string, number> = {};
    for (const s of this.seats.values()) {
      if (!s.ai && s.controlId > 0) map[s.peerId] = s.controlId;
    }
    return map;
  }

  private syncHumanLabels(world: WorldState): void {
    let sig = this.localName;
    for (const seat of this.seats.values()) {
      if (seat.ai) continue;
      sig += `|${seat.peerId}:${seat.faction}:${seat.controlId}:${seat.name}`;
    }
    if (sig === this.lastHumanLabelSig && world.humanDrivers && world.factionHumans) return;
    this.lastHumanLabelSig = sig;
    const drivers: Record<number, string> = {};
    const byFaction: Partial<Record<FactionId, string[]>> = {};
    for (const seat of this.seats.values()) {
      if (seat.ai) continue;
      if (seat.controlId > 0) drivers[seat.controlId] = seat.name;
      const list = (byFaction[seat.faction] ??= []);
      if (!list.includes(seat.name)) list.push(seat.name);
    }
    world.humanDrivers = drivers;
    world.factionHumans = byFaction;
    world.playerName = this.localName;
  }

  private pickDistinctUnit(world: WorldState, faction: FactionId, taken: Set<number>): number {
    const free = world.units.find(
      (x) => x.alive && x.faction === faction && x.kind !== 'soldier' && !taken.has(x.id),
    );
    if (free) {
      taken.add(free.id);
      return free.id;
    }
    const fallback = world.units.find((x) => x.alive && x.faction === faction);
    if (fallback) {
      taken.add(fallback.id);
      return fallback.id;
    }
    return 0;
  }

  private beginPlaying(): void {
    if (!this.isHost || !this.transport) return;
    window.clearInterval(this.lobbyTimer);
    this.seed = (Math.random() * 0xffffffff) >>> 0;
    this.assignFactions();
    const humanCount = [...this.seats.values()].filter((s) => !s.ai).length;
    const world = createWorld(this.seed, this.difficulty, Math.max(2, humanCount), this.gameMode);
    this.markHumanFactions(world);
    const taken = new Set<number>();
    for (const seat of this.seats.values()) {
      if (seat.ai) continue;
      seat.controlId = this.pickDistinctUnit(world, seat.faction, taken);
    }
    const hostSeat = this.seats.get(this.transport.id);
    if (hostSeat) {
      world.playerFaction = hostSeat.faction;
      world.controlId = hostSeat.controlId;
      this.localFaction = hostSeat.faction;
    }
    this.syncHumanLabels(world);
    this.world = world;
    this.phase = 'playing';
    this.resetDeltaTracking(world);

    const peerControls = this.peerControlsMap();
    const start: StartMsg = {
      v: PROTOCOL_VERSION,
      kind: 'start',
      seed: this.seed,
      difficulty: this.difficulty,
      cheats: this.cheats,
      allHumansOneTeam: this.allHumansOneTeam,
      mode: this.gameMode,
      mapId: world.config.mapId,
      assignments: [...this.seats.values()].map((s) => [s.peerId, s.faction]),
      snapshot: worldToSnapshot(
        world,
        [...this.seats.values()].map((s) => s.controlId),
        peerControls,
      ),
    };
    this.transport.broadcast(start, { reliable: true });
    this.lastSnapAt = performance.now();
    this.lastFullAt = performance.now();
    this.emitStatus();
    this.handlers.onStart?.(world);
    this.handlers.onWorld?.(world);
  }

  private resetDeltaTracking(world: WorldState): void {
    this.lastSentUnits.clear();
    for (const u of world.units) {
      if (u.alive) this.lastSentUnits.set(u.id, { tuple: unitToTuple(u), time: world.time });
    }
    this.sentProjIds = new Set(world.projectiles.map((p) => p.id));
    this.lastSentOwnership = world.ownership.slice();
    this.lastSentControls = JSON.stringify(this.peerControlsMap());
    this.lastSentModeTreaty = JSON.stringify(modeTreatyFields(world));
    this.lastSentPhase = `${world.phase}:${world.winner ?? -1}`;
    this.pendingEvents = [];
    this.deltaSeq = 0;
  }

  private assignFactions(): void {
    const humans = [...this.seats.values()].filter((s) => !s.ai);
    humans.sort((a, b) => a.peerId.localeCompare(b.peerId));
    if (this.allHumansOneTeam) {
      for (const s of humans) s.faction = 0 as FactionId;
      return;
    }
    let f = 0 as FactionId;
    for (const s of humans) {
      s.faction = f;
      f = ((f + 1) % ROOM_CAPACITY) as FactionId;
    }
  }

  private markHumanFactions(world: WorldState): void {
    const humanFactions = new Set(
      [...this.seats.values()].filter((s) => !s.ai).map((s) => s.faction),
    );
    for (const fac of world.factions) {
      fac.isPlayer = humanFactions.has(fac.id);
    }
  }

  hostStep(localCmd: UnitCommand | null): WorldState | null {
    if (!this.isHost || this.phase !== 'playing' || !this.world || !this.transport) return null;
    const now = performance.now();
    while (this.pendingWorldCmds.length) {
      const req = this.pendingWorldCmds.shift()!;
      if (!this.allowWorldCmd(req.peerId, req.cmd)) continue;
      if (
        req.cmd.k === 'spawnAt' ||
        req.cmd.k === 'respawnHome' ||
        req.cmd.k === 'icbmStock' ||
        req.cmd.k === 'icbmAutoAck' ||
        req.cmd.k === 'treaty'
      ) {
        // A peer may only redeploy a unit of its own faction.
        const seat = this.seats.get(req.peerId);
        const unit = this.world?.units.find((x) => x.id === req.unitId && x.alive);
        if (!seat || !unit || unit.faction !== seat.faction) continue;
      }
      queueWorldCmd(req.unitId, req.cmd);
    }

    const remotes: RemoteHumanInput[] = [];
    const activeRemoteSeats: Seat[] = [];
    for (const seat of this.seats.values()) {
      if (seat.peerId === this.transport.id) continue;
      if (seat.ai) continue;
      const stale = !seat.lastCmd || now - seat.lastInputAt > NET.inputStaleMs;
      remotes.push({
        peerId: seat.peerId,
        faction: seat.faction,
        controlId: seat.controlId,
        cmd: stale ? null : seat.lastCmd,
      });
      activeRemoteSeats.push(seat);
    }

    stepWorld(this.world, localCmd, { remotes });

    // Consume one-shot edge triggers so a single button press never repeats across ticks.
    for (let i = 0; i < activeRemoteSeats.length; i++) {
      const seat = activeRemoteSeats[i]!;
      const r = remotes[i];
      if (r) seat.controlId = r.controlId;
      if (seat.lastCmd) {
        seat.lastCmd.jumpNext = false;
        seat.lastCmd.jumpPrev = false;
        seat.lastCmd.jumpId = 0;
        seat.lastCmd.interact = false;
        seat.lastCmd.seeker = false;
      }
    }
    const hostSeat = this.seats.get(this.transport.id);
    if (hostSeat) hostSeat.controlId = this.world.controlId;
    this.syncHumanLabels(this.world);

    // Collect compact sim events for the next delta.
    for (const ev of this.world.events) {
      if (this.pendingEvents.length >= 24) break;
      const t = eventToTuple(ev);
      if (t) this.pendingEvents.push(t);
    }

    this.maybeBroadcastState(now);
    this.handlers.onWorld?.(this.world);
    return this.world;
  }

  /** Advance smooth client-side interpolation, projectiles, and VFX between host deltas. */
  clientStep(dt: number, localCmd: UnitCommand | null): WorldState | null {
    if (this.isHost || this.phase !== 'playing' || !this.world) return this.world;
    this.interp.step(this.world, dt, localCmd);
    return this.world;
  }

  sendInput(cmd: UnitCommand): void {
    if (this.isHost || !this.transport || this.phase !== 'playing') return;
    const edge = hasEdgeAction(cmd);
    const tuple = commandToTuple(cmd);
    const key = tuple.join(',');
    const now = performance.now();
    const active = Math.abs(cmd.throttle) > 0.02 || Math.abs(cmd.steer) > 0.02 || cmd.fire;
    const changed = key !== this.lastInputTuple;
    const minGap = active ? NET.inputMinIntervalMs : NET.inputHeartbeatMs;

    if (!edge) {
      if (!changed && now - this.lastInputSentAt < minGap) return;
      if (changed && now - this.lastInputSentAt < NET.inputMinIntervalMs * 0.5) return;
    }
    this.lastInputSentAt = now;
    this.lastInputTuple = key;
    const msg: InputMsg = {
      v: PROTOCOL_VERSION,
      kind: 'input',
      tick: this.world?.tick ?? 0,
      peerId: this.transport.id,
      cmd: tuple,
    };
    this.transport.send(msg, { reliable: edge });
  }

  requestWorldCmd(unitId: number, cmd: WorldCmd): { ok: boolean; message: string } {
    if (!this.transport || this.phase !== 'playing') {
      return { ok: false, message: 'No active match.' };
    }
    if (CHEAT_KINDS.has(cmd.k) && !this.cheats) {
      return { ok: false, message: 'Cheats are off for this match. The host can turn them on.' };
    }
    if (CHEAT_KINDS.has(cmd.k) && !this.isHost) {
      return { ok: false, message: 'Only the host can use cheat commands in multiplayer.' };
    }
    if (this.isHost) {
      if (!this.allowWorldCmd(this.transport.id, cmd)) {
        return { ok: false, message: 'That command is blocked.' };
      }
      queueWorldCmd(unitId, cmd);
      return { ok: true, message: 'Command queued.' };
    }
    this.transport.send(
      {
        v: PROTOCOL_VERSION,
        kind: 'worldcmd',
        peerId: this.transport.id,
        unitId,
        wire: encodeCommand(cmd),
      },
      { reliable: true },
    );
    return { ok: true, message: 'Sent to the host.' };
  }

  private allowWorldCmd(peerId: string, cmd: WorldCmd): boolean {
    if (!CHEAT_KINDS.has(cmd.k)) return true;
    if (!this.cheats) return false;
    return this.isHost && peerId === this.transport?.id;
  }

  private handoffToAi(peerId: string): void {
    const seat = this.seats.get(peerId);
    if (!seat || seat.ai) return;
    seat.ai = true;
    seat.lastCmd = null;
    if (this.world) {
      // Only hand the faction to AI if no other human player shares that faction.
      const stillHuman = [...this.seats.values()].some(
        (s) => !s.ai && s.faction === seat.faction,
      );
      const f = this.world.factions[seat.faction];
      if (f && !stillHuman) f.isPlayer = false;
      this.syncHumanLabels(this.world);
      this.world.message = `${seat.name} left the match.`;
      this.world.messageT = 2.5;
    }
    if (this.isHost) this.broadcastLobby();
    this.emitStatus();
  }

  private maybeBroadcastState(now: number): void {
    if (!this.world || !this.transport) return;
    // Skip work if no remote peers are connected.
    if (this.transport.getPeers().length === 0) return;

    const full = now - this.lastFullAt >= NET.fullResyncMs;
    const ticksPerDelta =
      this.transport.connectionPath === 'direct'
        ? NET.ticksPerSnapshot
        : NET.ticksPerSnapshotRelay;
    const intervalMs = (1000 / 60) * ticksPerDelta;
    if (!full && now - this.lastSnapAt < intervalMs) return;
    this.lastSnapAt = now;

    const peerControls = this.peerControlsMap();
    const controlIds = [...this.seats.values()].map((s) => s.controlId);
    if (full) {
      this.lastFullAt = now;
      this.transport.broadcast(worldToSnapshot(this.world, controlIds, peerControls), {
        reliable: true,
      });
      this.resetDeltaTracking(this.world);
      return;
    }

    this.deltaSeq++;
    const changedUnits: UnitTuple[] = [];
    const liveIds = new Set<number>();
    const humanControlled = new Set<number>(Object.values(peerControls));

    for (const u of this.world.units) {
      if (!u.alive) continue;
      liveIds.add(u.id);
      const tuple = unitToTuple(u);
      const prev = this.lastSentUnits.get(u.id);
      const isHuman = humanControlled.has(u.id);
      if (isHuman || tupleChanged(prev, tuple, this.world.time)) {
        changedUnits.push(tuple);
        this.lastSentUnits.set(u.id, { tuple, time: this.world.time });
      }
    }

    const removedUnits: number[] = [];
    for (const id of this.lastSentUnits.keys()) {
      if (!liveIds.has(id)) {
        removedUnits.push(id);
        this.lastSentUnits.delete(id);
      }
    }

    // Only transmit newly spawned projectiles and removed projectile ids;
    // clients advance existing projectiles locally by velocity.
    const newProjs = [];
    const liveP = new Set<number>();
    for (const p of this.world.projectiles) {
      liveP.add(p.id);
      if (!this.sentProjIds.has(p.id)) {
        newProjs.push(projectileToTuple(p));
      }
    }
    const removedProjectiles: number[] = [];
    for (const id of this.sentProjIds) {
      if (!liveP.has(id)) removedProjectiles.push(id);
    }
    this.sentProjIds = liveP;

    // Ownership patch when any territory changed hands.
    const ownershipPatch: number[] = [];
    for (let i = 0; i < this.world.ownership.length; i++) {
      const cur = this.world.ownership[i]!;
      if (this.lastSentOwnership[i] !== cur) {
        ownershipPatch.push(i, cur);
        this.lastSentOwnership[i] = cur;
      }
    }

    // Send peerControls whenever any human jumped or respawned on a new unit.
    const ctrlKey = JSON.stringify(peerControls);
    const sendControls = ctrlKey !== this.lastSentControls;
    if (sendControls) this.lastSentControls = ctrlKey;

    // Periodic faction treasury/alive sync (~every 10 deltas = ~1s).
    let factions: FactionTuple[] | undefined;
    if (this.deltaSeq % 10 === 0) {
      factions = this.world.factions.map((f) => [
        f.id,
        Math.round(f.treasury),
        f.alive ? 1 : 0,
        f.isPlayer ? 1 : 0,
        f.autoDrive ? 1 : 0,
      ]);
    }

    const phaseKey = `${this.world.phase}:${this.world.winner ?? -1}`;
    const phaseChanged = phaseKey !== this.lastSentPhase;
    if (phaseChanged) this.lastSentPhase = phaseKey;

    const mt = modeTreatyFields(this.world);
    const mtKey = JSON.stringify(mt);
    const mtChanged = mtKey !== this.lastSentModeTreaty;
    if (mtChanged) this.lastSentModeTreaty = mtKey;

    const ex = eventsExtrasFields(this.world, undefined, phaseChanged);
    // Keep hiddenGoals private per peer by omitting other factions' goals from broadcast deltas.
    const { hiddenGoals: _allHidden, ...publicEx } = ex;
    const exKey = JSON.stringify(publicEx);
    const exChanged = exKey !== this.lastSentExtras;
    if (exChanged) this.lastSentExtras = exKey;

    const events = this.pendingEvents.length ? this.pendingEvents.splice(0) : undefined;

    const delta: DeltaMsg = {
      v: PROTOCOL_VERSION,
      kind: 'delta',
      tick: this.world.tick,
      timeCenti: Math.round(this.world.time * 100),
      units: changedUnits,
      projectiles: newProjs,
      removedUnits: removedUnits.length ? removedUnits : undefined,
      removedProjectiles: removedProjectiles.length ? removedProjectiles : undefined,
      peerControls: sendControls ? peerControls : undefined,
      ownershipPatch: ownershipPatch.length ? ownershipPatch : undefined,
      factions,
      phase: phaseChanged ? this.world.phase : undefined,
      winner: phaseChanged ? (this.world.winner ?? -1) : undefined,
      events,
      ...(mtChanged ? mt : {}),
      ...(exChanged ? publicEx : {}),
    };

    const important = Boolean(ownershipPatch.length || phaseChanged || sendControls);
    this.transport.broadcast(delta, { reliable: important });
  }

  private transportHandlers() {
    return {
      onPeerJoin: (peer: TransportPeer) => {
        if (!this.isHost) return;
        if (this.seats.size >= ROOM_CAPACITY) return;
        if (this.phase === 'playing') {
          let faction = 0 as FactionId;
          if (!this.allHumansOneTeam) {
            const used = new Set([...this.seats.values()].map((s) => s.faction));
            for (let i = 0; i < ROOM_CAPACITY; i++) {
              if (!used.has(i as FactionId)) {
                faction = i as FactionId;
                break;
              }
            }
          }
          const seat: Seat = {
            peerId: peer.id,
            name: peer.name,
            faction,
            ready: true,
            controlId: 0,
            lastCmd: null,
            lastInputAt: 0,
            ai: false,
          };
          this.seats.set(peer.id, seat);
          if (this.world) {
            const f = this.world.factions[faction];
            if (f) f.isPlayer = true;
            const taken = new Set(
              [...this.seats.values()].filter((s) => !s.ai && s.controlId > 0).map((s) => s.controlId),
            );
            seat.controlId = this.pickDistinctUnit(this.world, faction, taken);
            this.syncHumanLabels(this.world);
            const peerControls = this.peerControlsMap();
            this.transport?.broadcast(
              {
                v: PROTOCOL_VERSION,
                kind: 'start',
                seed: this.seed,
                difficulty: this.difficulty,
                cheats: this.cheats,
                allHumansOneTeam: this.allHumansOneTeam,
                mode: this.gameMode,
                mapId: this.world.config.mapId,
                assignments: [...this.seats.values()].map((s) => [s.peerId, s.faction]),
                snapshot: worldToSnapshot(
                  this.world,
                  [...this.seats.values()].map((s) => s.controlId),
                  peerControls,
                ),
              },
              { reliable: true },
            );
          }
          this.emitStatus();
          return;
        }
        this.seats.set(peer.id, {
          peerId: peer.id,
          name: peer.name,
          faction: 0,
          ready: false,
          controlId: 0,
          lastCmd: null,
          lastInputAt: 0,
          ai: false,
        });
        this.broadcastLobby();
        this.emitStatus();
      },
      onPeerLeave: (peerId: string) => {
        if (this.phase === 'playing') this.handoffToAi(peerId);
        else {
          this.seats.delete(peerId);
          if (this.isHost) this.broadcastLobby();
        }
        this.emitStatus();
      },
      onMessage: (_peerId: string, msg: NetMessage) => this.onMessage(msg),
      onHostChange: () => this.emitStatus(),
      onState: () => this.emitStatus(),
    };
  }

  private onMessage(msg: NetMessage): void {
    switch (msg.kind) {
      case 'lobby':
        if (!this.isHost) this.applyLobby(msg);
        break;
      case 'ready': {
        const s = this.seats.get(msg.peerId);
        if (s) s.ready = msg.ready;
        if (this.isHost) this.broadcastLobby();
        this.emitStatus();
        break;
      }
      case 'cheats':
        if (!this.isHost) {
          this.cheats = msg.enabled;
          this.emitStatus();
        }
        break;
      case 'gameMode':
        if (!this.isHost && msg.mode) {
          this.gameMode = msg.mode;
          this.emitStatus();
        }
        break;
      case 'teamMode':
        if (!this.isHost) {
          this.allHumansOneTeam = msg.allHumansOneTeam;
          this.emitStatus();
        }
        break;
      case 'start':
        if (!this.isHost) this.onStartMsg(msg);
        break;
      case 'snapshot':
        if (!this.isHost && this.world && this.transport) {
          applySnapshot(this.world, msg, this.localFaction, this.transport.id);
          this.applyPeerControls(msg.peerControls);
          this.syncHumanLabels(this.world);
          this.interp.ingest(this.world);
          this.handlers.onWorld?.(this.world);
        }
        break;
      case 'delta':
        if (!this.isHost && this.world && this.transport) {
          if (msg.tick < this.world.tick) break;
          // Preserve smooth rendered positions only for units touched by this delta.
          const updatedIds = this.updatedIdsScratch;
          updatedIds.clear();
          for (let i = 0; i < msg.units.length; i++) updatedIds.add(msg.units[i]![0]);
          const prevPos = this.prevPosScratch;
          prevPos.clear();
          if (updatedIds.size > 0) {
            for (const u of this.world.units) {
              if (updatedIds.has(u.id)) prevPos.set(u.id, [u.x, u.y, u.angle, u.turret]);
            }
          }
          applyDelta(this.world, msg, this.transport.id);
          this.applyPeerControls(msg.peerControls);
          this.syncHumanLabels(this.world);
          this.interp.ingest(this.world, updatedIds);
          if (prevPos.size > 0) {
            for (const u of this.world.units) {
              const p = prevPos.get(u.id);
              if (p) {
                u.x = p[0];
                u.y = p[1];
                u.angle = p[2];
                u.turret = p[3];
              }
            }
          }
          this.handlers.onWorld?.(this.world);
        }
        break;
      case 'input':
        if (this.isHost) {
          const seat = this.seats.get(msg.peerId);
          if (!seat || seat.ai) break;
          const incoming = commandFromTuple(msg.cmd);
          // Preserve any unconsumed edge flags if multiple inputs arrive before the next tick.
          if (seat.lastCmd) {
            incoming.jumpNext = incoming.jumpNext || seat.lastCmd.jumpNext;
            incoming.jumpPrev = incoming.jumpPrev || seat.lastCmd.jumpPrev;
            if (!incoming.jumpId && seat.lastCmd.jumpId) incoming.jumpId = seat.lastCmd.jumpId;
            incoming.interact = incoming.interact || seat.lastCmd.interact;
            incoming.seeker = incoming.seeker || seat.lastCmd.seeker;
          }
          seat.lastCmd = incoming;
          seat.lastInputAt = performance.now();
        }
        break;
      case 'worldcmd':
        if (this.isHost) {
          const cmd = decodeCommand(msg.wire);
          if (cmd) this.pendingWorldCmds.push({ peerId: msg.peerId, unitId: msg.unitId, cmd });
        }
        break;
      case 'assign': {
        const s = this.seats.get(msg.peerId);
        if (s) {
          s.faction = msg.faction;
          s.controlId = msg.controlId;
        }
        if (this.transport && msg.peerId === this.transport.id) {
          this.localFaction = msg.faction;
          if (this.world) {
            this.world.playerFaction = msg.faction;
            this.world.controlId = msg.controlId;
          }
        }
        if (this.world) this.syncHumanLabels(this.world);
        this.emitStatus();
        break;
      }
      default:
        break;
    }
  }

  private applyPeerControls(peerControls?: Record<string, number>): void {
    if (!peerControls) return;
    for (const [peerId, cid] of Object.entries(peerControls)) {
      const seat = this.seats.get(peerId);
      if (seat) seat.controlId = cid;
    }
    if (this.transport && this.world) {
      const myCid = peerControls[this.transport.id];
      if (myCid && myCid > 0) this.world.controlId = myCid;
    }
  }

  private onStartMsg(msg: StartMsg): void {
    this.cheats = msg.cheats;
    this.allHumansOneTeam = Boolean(msg.allHumansOneTeam);
    if (msg.mode) this.gameMode = msg.mode;
    this.seed = msg.seed;
    this.difficulty = msg.difficulty;
    for (const [peerId, faction] of msg.assignments) {
      const existing = this.seats.get(peerId);
      if (existing) existing.faction = faction;
      else {
        this.seats.set(peerId, {
          peerId,
          name: peerId.slice(0, 6),
          faction,
          ready: true,
          controlId: 0,
          lastCmd: null,
          lastInputAt: 0,
          ai: false,
        });
      }
      if (this.transport && peerId === this.transport.id) this.localFaction = faction;
    }
    const localId = this.transport?.id;
    this.world = worldFromSnapshot(msg.snapshot, this.localFaction, localId);
    this.applyPeerControls(msg.snapshot.peerControls);
    const me = localId ? this.seats.get(localId) : undefined;
    if (me && !me.controlId) me.controlId = this.world.controlId;
    this.syncHumanLabels(this.world);
    this.lastHumanLabelSig = '';
    this.interp.clear();
    this.interp.ingest(this.world);
    this.phase = 'playing';
    this.emitStatus();
    this.handlers.onStart?.(this.world);
    this.handlers.onWorld?.(this.world);
  }

  private applyLobby(msg: LobbyMsg): void {
    this.room = msg.room;
    this.difficulty = msg.difficulty;
    this.seed = msg.seed;
    this.startsAt = msg.startsAt;
    this.cheats = msg.cheats;
    this.allHumansOneTeam = Boolean(msg.allHumansOneTeam);
    if (msg.mode) this.gameMode = msg.mode;
    this.phase = msg.phase === 'playing' ? 'playing' : 'lobby';
    const seen = new Set<string>();
    for (const seat of msg.seats) {
      seen.add(seat.peerId);
      const cur = this.seats.get(seat.peerId);
      if (cur) {
        cur.name = seat.name;
        cur.faction = seat.faction;
        cur.ready = seat.ready;
      } else {
        this.seats.set(seat.peerId, {
          peerId: seat.peerId,
          name: seat.name,
          faction: seat.faction,
          ready: seat.ready,
          controlId: 0,
          lastCmd: null,
          lastInputAt: 0,
          ai: false,
        });
      }
    }
    for (const id of [...this.seats.keys()]) {
      if (!seen.has(id)) this.seats.delete(id);
    }
    this.emitStatus();
  }

  private broadcastLobby(): void {
    if (!this.isHost || !this.transport) return;
    const msg: LobbyMsg = {
      v: PROTOCOL_VERSION,
      kind: 'lobby',
      hostId: this.transport.id,
      room: this.room,
      phase: this.phase === 'playing' ? 'playing' : 'lobby',
      difficulty: this.difficulty,
      seed: this.seed,
      startsAt: this.startsAt,
      cheats: this.cheats,
      allHumansOneTeam: this.allHumansOneTeam,
      mode: this.gameMode,
      seats: [...this.seats.values()].map((s) => ({
        peerId: s.peerId,
        name: s.name,
        faction: s.faction,
        ready: s.ready,
      })),
    };
    this.transport.broadcast(msg, { reliable: true });
  }

  private emitStatus(): void {
    this.handlers.onStatus?.(this.status);
  }

  async close(): Promise<void> {
    window.clearInterval(this.lobbyTimer);
    this.transport?.disconnect();
    this.transport = null;
    this.world = null;
    this.seats.clear();
    this.lastSentUnits.clear();
    this.sentProjIds.clear();
    this.pendingEvents = [];
    this.interp.clear();
    this.phase = 'closed';
    this.emitStatus();
    this.phase = 'idle';
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => window.setTimeout(r, ms));
}
