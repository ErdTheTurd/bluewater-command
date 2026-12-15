/**
 * WebRTC data-channel transport with Supabase Realtime signaling and relay fallback.
 */

import { ICE_SERVERS, NET, ROOM_CAPACITY, normalizeRoomCode } from './config';
import { CHANNEL, type NetMessage, type PeerRole } from './protocol';
import {
  RoomChannel,
  randomPeerId,
  type PresenceMeta,
  type SignalEnvelope,
} from './signaling';
import type {
  NetTransport,
  NetTransportHandlers,
  TransportPeer,
  TransportState,
} from './transport';
import { WebrtcLink, type LinkPath } from './webrtcLink';

export interface P2PTransportOptions {
  role: PeerRole;
  name?: string;
  handlers?: NetTransportHandlers;
  /** Prefer Realtime relay only (skip WebRTC). Useful for tests. */
  preferRelay?: boolean;
}

export class P2PTransport implements NetTransport {
  readonly id: string;
  state: TransportState = 'idle';
  private readonly role: PeerRole;
  private readonly name: string;
  private readonly handlers: NetTransportHandlers;
  private readonly preferRelay: boolean;
  private room: RoomChannel | null = null;
  private links = new Map<string, WebrtcLink>();
  private peers = new Map<string, TransportPeer>();
  private hostId: string | null = null;
  private roomCode = '';
  private pingTimer = 0;
  private lastRtt = 0;
  private path: LinkPath = 'none';
  private pingSentAt = 0;

  constructor(opts: P2PTransportOptions) {
    this.id = randomPeerId();
    this.role = opts.role;
    this.name = (opts.name ?? 'Commander').slice(0, 24);
    this.handlers = opts.handlers ?? {};
    this.preferRelay = !!opts.preferRelay;
  }

  get rttMs(): number {
    return this.lastRtt;
  }

  get connectionPath(): LinkPath {
    return this.path;
  }

  getRoomCode(): string {
    return this.roomCode;
  }

  async connect(roomId: string, opts?: { name?: string; preferRelay?: boolean }): Promise<void> {
    if (this.state === 'connected' || this.state === 'connecting') return;
    this.state = 'connecting';
    this.handlers.onState?.('connecting');
    this.roomCode = normalizeRoomCode(roomId);
    const preferRelay = opts?.preferRelay ?? this.preferRelay;
    const room = new RoomChannel({
      peerId: this.id,
      room: this.roomCode,
      name: opts?.name ?? this.name,
      role: this.role,
      handlers: {
        onSignal: (env) => void this.onSignal(env),
        onPresence: (peers) => this.onPresence(peers),
        onStatus: () => {
          /* status mirrored via connect promise */
        },
      },
    });
    await room.connect();
    this.room = room;
    this.hostId = this.role === 'host' ? this.id : null;
    this.state = 'connected';
    this.handlers.onState?.('connected');

    await room.send({
      kind: 'hello',
      name: this.name,
      payload: JSON.stringify({ role: this.role }),
    });

    if (preferRelay) {
      this.path = 'relay';
    }

    this.pingTimer = window.setInterval(() => this.tickPing(), NET.pingMs);
  }

  private onPresence(list: PresenceMeta[]): void {
    const seen = new Set<string>();
    for (const m of list) {
      if (m.peerId === this.id) continue;
      seen.add(m.peerId);
      if (!this.peers.has(m.peerId)) {
        if (this.peers.size + 1 >= ROOM_CAPACITY && this.role === 'host') {
          /* still track; host enforces seats in session */
        }
        const peer: TransportPeer = {
          id: m.peerId,
          name: m.name,
          role: m.role,
        };
        this.peers.set(m.peerId, peer);
        this.handlers.onPeerJoin?.(peer);
        if (m.role === 'host') {
          this.hostId = m.peerId;
          this.handlers.onHostChange?.(m.peerId);
        }
        void this.ensureLink(m.peerId, m.role === 'host');
      }
    }
    for (const id of [...this.peers.keys()]) {
      if (!seen.has(id)) {
        this.dropPeer(id, 'left');
      }
    }
    if (this.role === 'host') this.hostId = this.id;
  }

  private async ensureLink(remoteId: string, remoteIsHost: boolean): Promise<void> {
    if (this.links.has(remoteId) || !this.room) return;
    const polite = this.id > remoteId;
    const link = new WebrtcLink(remoteId, this.room, {
      polite,
      handlers: {
        onOpen: (path) => {
          this.path = path;
        },
        onPath: (path) => {
          this.path = path;
        },
        onMessage: (msg) => this.handlers.onMessage?.(remoteId, msg, CHANNEL.game),
        onClose: () => {
          /* presence sync will drop if gone */
        },
      },
    });
    this.links.set(remoteId, link);
    if (this.preferRelay) {
      link.useRelay();
      return;
    }
    // Host dials clients; clients wait for offers (or dial if they are lower id for glare).
    if (this.role === 'host' || (!remoteIsHost && this.id < remoteId)) {
      await link.startAsHost();
    } else {
      link.prepareAsClient();
    }
  }

  private async onSignal(env: SignalEnvelope): Promise<void> {
    if (env.kind === 'hello') {
      const peer: TransportPeer = {
        id: env.from,
        name: env.name ?? 'Commander',
        role: 'client',
      };
      try {
        const payload = env.payload ? (JSON.parse(env.payload) as { role?: PeerRole }) : null;
        if (payload?.role) peer.role = payload.role;
      } catch {
        /* ignore */
      }
      if (!this.peers.has(peer.id)) {
        this.peers.set(peer.id, peer);
        this.handlers.onPeerJoin?.(peer);
      }
      if (peer.role === 'host') {
        this.hostId = peer.id;
        this.handlers.onHostChange?.(peer.id);
      }
      await this.ensureLink(peer.id, peer.role === 'host');
      return;
    }
    if (env.kind === 'ping' && env.payload) {
      await this.room?.send({ kind: 'pong', to: env.from, payload: env.payload, t: Date.now() });
      return;
    }
    if (env.kind === 'pong' && env.payload) {
      const sent = Number(env.payload);
      if (Number.isFinite(sent) && sent === this.pingSentAt) {
        this.lastRtt = Math.max(0, Date.now() - sent);
      }
      return;
    }
    if (env.kind === 'leave') {
      this.dropPeer(env.from, 'leave');
      return;
    }
    let link = this.links.get(env.from);
    if (!link) {
      await this.ensureLink(env.from, false);
      link = this.links.get(env.from);
    }
    if (link) await link.handleSignal(env);
    else if (env.kind === 'relay' && env.payload && this.room) {
      const msg = this.room.decodeRelay(env);
      if (msg) this.handlers.onMessage?.(env.from, msg, CHANNEL.game);
    }
  }

  private dropPeer(id: string, reason: string): void {
    const link = this.links.get(id);
    link?.close();
    this.links.delete(id);
    if (this.peers.delete(id)) this.handlers.onPeerLeave?.(id, reason);
  }

  private tickPing(): void {
    if (!this.room || this.state !== 'connected') return;
    this.pingSentAt = Date.now();
    const target = this.role === 'host' ? [...this.peers.keys()][0] : this.hostId;
    if (!target) return;
    void this.room.send({ kind: 'ping', to: target, payload: String(this.pingSentAt) });
  }

  disconnect(): void {
    window.clearInterval(this.pingTimer);
    for (const link of this.links.values()) link.close();
    this.links.clear();
    this.peers.clear();
    const room = this.room;
    this.room = null;
    void room?.disconnect();
    this.state = 'closed';
    this.handlers.onState?.('closed');
  }

  send(msg: NetMessage, _opts?: { channel?: string; reliable?: boolean }): void {
    const target = this.role === 'host' ? null : this.hostId;
    if (target) {
      const link = this.links.get(target);
      if (link) {
        link.send(msg);
        return;
      }
      void this.room?.relay(msg, target);
      return;
    }
    this.broadcast(msg);
  }

  broadcast(msg: NetMessage, _opts?: { channel?: string; reliable?: boolean }): void {
    if (this.peers.size === 0) {
      void this.room?.relay(msg);
      return;
    }
    for (const id of this.peers.keys()) {
      const link = this.links.get(id);
      if (link) link.send(msg);
      else void this.room?.relay(msg, id);
    }
  }

  getPeers(): TransportPeer[] {
    return [...this.peers.values()];
  }

  getHostId(): string | null {
    return this.hostId;
  }
}

/** Re-export ICE for docs/tests. */
export { ICE_SERVERS };
