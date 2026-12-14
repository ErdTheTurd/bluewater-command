/**
 * Transport-agnostic seam for future online play.
 *
 * Planned stack (later PR, not this one):
 * - Preferred: peer-to-peer WebRTC data channels
 * - Signaling: Supabase Realtime on the owner's shared project
 * - Fallback: Supabase Realtime relay when ICE/direct path fails
 *
 * Both WebRtcTransport and RelayTransport will implement NetTransport.
 * This PR ships only the interface + a local stub — no Supabase/WebRTC deps.
 */

import type { NetMessage, PeerRole } from './protocol';
import { CHANNEL, decodeMessage, encodeMessage } from './protocol';

export type TransportState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'closed';

export interface TransportPeer {
  id: string;
  name: string;
  role: PeerRole;
}

export interface NetTransportHandlers {
  onState?: (state: TransportState) => void;
  onPeerJoin?: (peer: TransportPeer) => void;
  onPeerLeave?: (peerId: string, reason?: string) => void;
  onMessage?: (peerId: string, msg: NetMessage, channel: string) => void;
  /** Host election / migration hint from signaling layer. */
  onHostChange?: (hostId: string) => void;
}

export interface NetTransport {
  readonly id: string;
  readonly state: TransportState;
  connect(roomId: string, opts?: { name?: string; preferRelay?: boolean }): Promise<void>;
  disconnect(): void;
  /** Send on the game channel (unit deltas / inputs). */
  send(msg: NetMessage, opts?: { channel?: string; reliable?: boolean }): void;
  /** Broadcast to all peers. */
  broadcast(msg: NetMessage, opts?: { channel?: string; reliable?: boolean }): void;
  getPeers(): TransportPeer[];
  getHostId(): string | null;
}

/**
 * Local no-op transport for solo play and headless tests.
 * Online implementations live in a later PR.
 */
export class LocalTransport implements NetTransport {
  readonly id = 'local';
  state: TransportState = 'idle';
  private handlers: NetTransportHandlers;

  constructor(handlers: NetTransportHandlers = {}) {
    this.handlers = handlers;
  }

  async connect(_roomId: string): Promise<void> {
    this.state = 'connected';
    this.handlers.onState?.('connected');
  }

  disconnect(): void {
    this.state = 'closed';
    this.handlers.onState?.('closed');
  }

  send(_msg: NetMessage): void {
    /* solo — no peers */
  }

  broadcast(_msg: NetMessage): void {
    /* solo — no peers */
  }

  getPeers(): TransportPeer[] {
    return [];
  }

  getHostId(): string | null {
    return this.id;
  }
}

/**
 * Documentation stub describing the WebRTC + relay split for the next PR.
 * Not instantiated in v1.
 */
export interface TransportFactoryOptions {
  /** Supabase project URL — signaling + relay. */
  supabaseUrl?: string;
  /** Publishable key only; never service-role. */
  supabaseAnonKey?: string;
  /** ICE servers for WebRTC. */
  iceServers?: RTCIceServer[];
  handlers?: NetTransportHandlers;
}

/**
 * Future: try WebRTC first; on failure or preferRelay, use Realtime broadcast/presence
 * as a full-message relay with the same NetMessage payloads.
 */
export type TransportFactory = (opts: TransportFactoryOptions) => NetTransport;

export { CHANNEL, decodeMessage, encodeMessage };
