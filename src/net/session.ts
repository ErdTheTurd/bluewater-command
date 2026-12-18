/**
 * Host-authoritative match session over P2PTransport.
 * Host runs the sim; clients send inputs / optional worldcmds and render snapshots.
 */

import { commandFromTuple, commandToTuple } from '../sim/commands';
import { decodeCommand, encodeCommand } from '../sim/powers/worldCmd';
import {
  createWorld,
  queueWorldCmd,
  stepWorld,
  type RemoteHumanInput,
} from '../sim/sim';
import type { DifficultyId, FactionId, UnitCommand, WorldCmd, WorldState } from '../sim/types';
import { applyDelta, applySnapshot, worldFromSnapshot } from './apply';
import { LOBBY_MS, NET, ROOM_CAPACITY, makeRoomCode, normalizeRoomCode } from './config';
import {
  PROTOCOL_VERSION,
  projectileToTuple,
  unitToTuple,
  worldToSnapshot,
  type DeltaMsg,
  type InputMsg,
  type LobbyMsg,
  type NetMessage,
  type StartMsg,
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

export class MatchSession {
  private transport: P2PTransport | null = null;
  private handlers: SessionHandlers;
  private mode: MatchMode = 'solo';
  private phase: SessionStatus['phase'] = 'idle';
  private room = '';
  private isHost = false;
  private cheats = false;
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
  private knownUnitIds = new Set<number>();
  private knownProjIds = new Set<number>();
  private pendingWorldCmds: Array<{ peerId: string; unitId: number; cmd: WorldCmd }> = [];
  private lastInputSentAt = 0;
  private lastInputTuple: string = '';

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
    this.transport?.broadcast({
      v: PROTOCOL_VERSION,
      kind: 'ready',
      peerId: me.peerId,
      ready,
    });
    if (this.isHost) this.broadcastLobby();
    this.emitStatus();
  }

  setCheats(enabled: boolean): void {
    if (!this.isHost) return;
    this.cheats = enabled;
    this.transport?.broadcast({ v: PROTOCOL_VERSION, kind: 'cheats', enabled });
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

  private beginPlaying(): void {
    if (!this.isHost || !this.transport) return;
    window.clearInterval(this.lobbyTimer);
    this.seed = (Math.random() * 0xffffffff) >>> 0;
    this.assignFactions();
    const humanCount = [...this.seats.values()].filter((s) => !s.ai).length;
    const world = createWorld(this.seed, this.difficulty, Math.max(2, humanCount));
    this.markHumanFactions(world);
    for (const seat of this.seats.values()) {
      const u = world.units.find((x) => x.alive && x.faction === seat.faction);
      seat.controlId = u?.id ?? 0;
    }
    const hostSeat = this.seats.get(this.transport.id);
    if (hostSeat) {
      world.playerFaction = hostSeat.faction;
      world.controlId = hostSeat.controlId;
      this.localFaction = hostSeat.faction;
    }
    this.world = world;
    this.phase = 'playing';
    this.knownUnitIds = new Set(world.units.filter((u) => u.alive).map((u) => u.id));
    this.knownProjIds = new Set(world.projectiles.map((p) => p.id));
    const start: StartMsg = {
      v: PROTOCOL_VERSION,
      kind: 'start',
      seed: this.seed,
      difficulty: this.difficulty,
      cheats: this.cheats,
      assignments: [...this.seats.values()].map((s) => [s.peerId, s.faction]),
      snapshot: worldToSnapshot(
        world,
        [...this.seats.values()].map((s) => s.controlId),
      ),
    };
    this.transport.broadcast(start);
    this.lastSnapAt = performance.now();
    this.lastFullAt = performance.now();
    this.emitStatus();
    this.handlers.onStart?.(world);
    this.handlers.onWorld?.(world);
  }

  private assignFactions(): void {
    const humans = [...this.seats.values()].filter((s) => !s.ai);
    humans.sort((a, b) => a.peerId.localeCompare(b.peerId));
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
      if (req.cmd.k === 'spawnAt' || req.cmd.k === 'respawnHome') {
        // A peer may only redeploy a unit of its own faction.
        const seat = this.seats.get(req.peerId);
        const unit = this.world?.units.find((x) => x.id === req.unitId && x.alive);
        if (!seat || !unit || unit.faction !== seat.faction) continue;
      }
      queueWorldCmd(req.unitId, req.cmd);
    }

    const remotes: RemoteHumanInput[] = [];
    for (const seat of this.seats.values()) {
      if (seat.peerId === this.transport.id) continue;
      if (seat.ai) continue;
      const stale = !seat.lastCmd || now - seat.lastInputAt > NET.inputStaleMs;
      remotes.push({
        faction: seat.faction,
        controlId: seat.controlId,
        cmd: stale ? null : seat.lastCmd,
      });
    }

    stepWorld(this.world, localCmd, { remotes });
    let ri = 0;
    for (const seat of this.seats.values()) {
      if (seat.peerId === this.transport.id) {
        seat.controlId = this.world.controlId;
        continue;
      }
      if (seat.ai) continue;
      const r = remotes[ri++];
      if (r) seat.controlId = r.controlId;
    }

    this.maybeBroadcastState(now);
    this.handlers.onWorld?.(this.world);
    return this.world;
  }

  sendInput(cmd: UnitCommand): void {
    if (this.isHost || !this.transport || this.phase !== 'playing') return;
    const tuple = commandToTuple(cmd);
    const key = tuple.join(',');
    const now = performance.now();
    const active = Math.abs(cmd.throttle) > 0.02 || Math.abs(cmd.steer) > 0.02 || cmd.fire;
    const changed = key !== this.lastInputTuple;
    const minGap = active ? NET.inputMinIntervalMs : NET.inputHeartbeatMs;
    if (!changed && now - this.lastInputSentAt < minGap) return;
    if (changed && now - this.lastInputSentAt < NET.inputMinIntervalMs * 0.5) return;
    this.lastInputSentAt = now;
    this.lastInputTuple = key;
    const msg: InputMsg = {
      v: PROTOCOL_VERSION,
      kind: 'input',
      tick: this.world?.tick ?? 0,
      peerId: this.transport.id,
      cmd: tuple,
    };
    this.transport.send(msg);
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
    this.transport.send({
      v: PROTOCOL_VERSION,
      kind: 'worldcmd',
      peerId: this.transport.id,
      unitId,
      wire: encodeCommand(cmd),
    });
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
      const f = this.world.factions[seat.faction];
      if (f) f.isPlayer = false;
      this.world.message = `${seat.name} dropped. Their navy is under AI control now.`;
      this.world.messageT = 2.5;
    }
    if (this.isHost) this.broadcastLobby();
    this.emitStatus();
  }

  private maybeBroadcastState(now: number): void {
    if (!this.world || !this.transport) return;
    const full = now - this.lastFullAt >= NET.fullResyncMs;
    if (!full && now - this.lastSnapAt < (1000 / 60) * NET.ticksPerSnapshot) return;
    this.lastSnapAt = now;
    const controlIds = [...this.seats.values()].map((s) => s.controlId);
    if (full) {
      this.lastFullAt = now;
      this.transport.broadcast(worldToSnapshot(this.world, controlIds));
      this.knownUnitIds = new Set(this.world.units.filter((u) => u.alive).map((u) => u.id));
      this.knownProjIds = new Set(this.world.projectiles.map((p) => p.id));
      return;
    }
    const liveUnits = this.world.units.filter((u) => u.alive);
    const liveIds = new Set(liveUnits.map((u) => u.id));
    const removedUnits = [...this.knownUnitIds].filter((id) => !liveIds.has(id));
    const liveProjs = this.world.projectiles;
    const liveP = new Set(liveProjs.map((p) => p.id));
    const removedProjectiles = [...this.knownProjIds].filter((id) => !liveP.has(id));
    const delta: DeltaMsg = {
      v: PROTOCOL_VERSION,
      kind: 'delta',
      tick: this.world.tick,
      timeCenti: Math.round(this.world.time * 100),
      units: liveUnits.map(unitToTuple),
      projectiles: liveProjs.map(projectileToTuple),
      removedUnits: removedUnits.length ? removedUnits : undefined,
      removedProjectiles: removedProjectiles.length ? removedProjectiles : undefined,
      controlId: this.world.controlId,
      comms: this.world.comms.slice(-8).map((c) => [
        c.id,
        c.faction,
        c.unitId,
        Math.round(c.time * 100),
        c.name.slice(0, 40),
        c.text.slice(0, 160),
      ]),
    };
    this.transport.broadcast(delta);
    this.knownUnitIds = liveIds;
    this.knownProjIds = liveP;
  }

  private transportHandlers() {
    return {
      onPeerJoin: (peer: TransportPeer) => {
        if (!this.isHost) return;
        if (this.seats.size >= ROOM_CAPACITY) return;
        if (this.phase === 'playing') {
          const used = new Set([...this.seats.values()].map((s) => s.faction));
          let faction = 0 as FactionId;
          for (let i = 0; i < ROOM_CAPACITY; i++) {
            if (!used.has(i as FactionId)) {
              faction = i as FactionId;
              break;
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
            const u = this.world.units.find((x) => x.alive && x.faction === faction);
            seat.controlId = u?.id ?? 0;
            this.transport?.broadcast({
              v: PROTOCOL_VERSION,
              kind: 'start',
              seed: this.seed,
              difficulty: this.difficulty,
              cheats: this.cheats,
              assignments: [...this.seats.values()].map((s) => [s.peerId, s.faction]),
              snapshot: worldToSnapshot(
                this.world,
                [...this.seats.values()].map((s) => s.controlId),
              ),
            });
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
      case 'start':
        if (!this.isHost) this.onStartMsg(msg);
        break;
      case 'snapshot':
        if (!this.isHost && this.world) {
          applySnapshot(this.world, msg, this.localFaction);
          this.handlers.onWorld?.(this.world);
        }
        break;
      case 'delta':
        if (!this.isHost && this.world) {
          applyDelta(this.world, msg);
          const me = this.transport && this.seats.get(this.transport.id);
          if (me?.controlId) this.world.controlId = me.controlId;
          this.handlers.onWorld?.(this.world);
        }
        break;
      case 'input':
        if (this.isHost) {
          const seat = this.seats.get(msg.peerId);
          if (!seat || seat.ai) break;
          seat.lastCmd = commandFromTuple(msg.cmd);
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
        this.emitStatus();
        break;
      }
      default:
        break;
    }
  }

  private onStartMsg(msg: StartMsg): void {
    this.cheats = msg.cheats;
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
    this.world = worldFromSnapshot(msg.snapshot, this.localFaction);
    const me = this.transport && this.seats.get(this.transport.id);
    if (me) me.controlId = this.world.controlId;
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
    this.phase = msg.phase === 'playing' ? 'playing' : 'lobby';
    for (const seat of msg.seats) {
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
      seats: [...this.seats.values()].map((s) => ({
        peerId: s.peerId,
        name: s.name,
        faction: s.faction,
        ready: s.ready,
      })),
    };
    this.transport.broadcast(msg);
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
    this.phase = 'closed';
    this.emitStatus();
    this.phase = 'idle';
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => window.setTimeout(r, ms));
}
