/**
 * Supabase Realtime signaling for WebRTC offers/answers/ICE, and the
 * full-message relay path when a direct peer connection never comes up.
 */

import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import {
  CHANNEL_PREFIX,
  ROOM_CHANNEL_PREFIX,
  SUPABASE_PUBLISHABLE_KEY,
  SUPABASE_URL,
  normalizeRoomCode,
} from './config';
import { decodeMessage, type NetMessage } from './protocol';

export type SignalKind = 'hello' | 'offer' | 'answer' | 'ice' | 'relay' | 'leave' | 'ping' | 'pong';

export interface SignalEnvelope {
  v: 1;
  kind: SignalKind;
  from: string;
  to?: string; // omitted = broadcast to room
  room: string;
  name?: string;
  /** SDP / ICE string or direct NetMessage object on relay path (avoids double JSON encoding). */
  payload?: string | NetMessage;
  t?: number;
}

export interface PresenceMeta {
  peerId: string;
  name: string;
  role: 'host' | 'client';
  joinedAt: number;
}

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  client ??= createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    realtime: { params: { eventsPerSecond: 80 } },
  });
  return client;
}

export function roomChannelName(code: string): string {
  return `${ROOM_CHANNEL_PREFIX}${normalizeRoomCode(code)}`;
}

export function assertBluewaterChannel(name: string): void {
  if (!name.startsWith(CHANNEL_PREFIX)) {
    throw new Error(`Refusing channel outside ${CHANNEL_PREFIX}`);
  }
}

export interface SignalHandlers {
  onSignal?: (msg: SignalEnvelope) => void;
  onPresence?: (peers: PresenceMeta[]) => void;
  onStatus?: (status: string) => void;
}

export class RoomChannel {
  private channel: RealtimeChannel | null = null;
  private handlers: SignalHandlers;
  readonly peerId: string;
  readonly room: string;
  readonly name: string;
  role: 'host' | 'client';

  constructor(opts: {
    peerId: string;
    room: string;
    name: string;
    role: 'host' | 'client';
    handlers?: SignalHandlers;
  }) {
    this.peerId = opts.peerId;
    this.room = normalizeRoomCode(opts.room);
    this.name = opts.name.slice(0, 24) || 'Commander';
    this.role = opts.role;
    this.handlers = opts.handlers ?? {};
  }

  async connect(): Promise<void> {
    const topic = roomChannelName(this.room);
    assertBluewaterChannel(topic);
    const ch = supabase().channel(topic, {
      config: { broadcast: { self: false, ack: false }, presence: { key: this.peerId } },
    });
    ch.on('broadcast', { event: 'sig' }, ({ payload }) => {
      const msg = payload as SignalEnvelope;
      if (!msg || msg.v !== 1 || typeof msg.from !== 'string') return;
      if (msg.from === this.peerId) return;
      if (msg.to && msg.to !== this.peerId) return;
      this.handlers.onSignal?.(msg);
    });
    ch.on('presence', { event: 'sync' }, () => this.emitPresence(ch));

    const ok = await new Promise<boolean>((resolve) => {
      const timer = window.setTimeout(() => resolve(false), 8_000);
      ch.subscribe((status) => {
        this.handlers.onStatus?.(status);
        if (status === 'SUBSCRIBED') {
          window.clearTimeout(timer);
          resolve(true);
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          window.clearTimeout(timer);
          resolve(false);
        }
      });
    });
    if (!ok) {
      await supabase().removeChannel(ch);
      throw new Error('Could not reach the lobby channel.');
    }
    const tracked = await ch.track({
      peerId: this.peerId,
      name: this.name,
      role: this.role,
      joinedAt: Date.now(),
    } satisfies PresenceMeta);
    if (tracked !== 'ok') {
      await supabase().removeChannel(ch);
      throw new Error('Could not join the room.');
    }
    this.channel = ch;
    this.emitPresence(ch);
  }

  private emitPresence(ch: RealtimeChannel): void {
    const peers: PresenceMeta[] = [];
    for (const metas of Object.values(ch.presenceState<PresenceMeta>())) {
      const m = metas[0];
      if (m?.peerId) peers.push(m);
    }
    this.handlers.onPresence?.(peers);
  }

  async send(msg: Omit<SignalEnvelope, 'v' | 'from' | 'room'> & { kind: SignalKind }): Promise<void> {
    if (!this.channel) return;
    const envelope: SignalEnvelope = {
      v: 1,
      from: this.peerId,
      room: this.room,
      ...msg,
    };
    await this.channel.send({ type: 'broadcast', event: 'sig', payload: envelope });
  }

  /** Relay a game NetMessage through Realtime (fallback path) without double JSON encoding. */
  async relay(net: NetMessage, to?: string): Promise<void> {
    await this.send({ kind: 'relay', to, payload: net });
  }

  decodeRelay(env: SignalEnvelope): NetMessage | null {
    if (env.kind !== 'relay' || !env.payload) return null;
    if (typeof env.payload === 'string') return decodeMessage(env.payload);
    return typeof env.payload.kind === 'string' ? env.payload : null;
  }

  async disconnect(): Promise<void> {
    const ch = this.channel;
    this.channel = null;
    if (!ch) return;
    try {
      await this.send({ kind: 'leave' });
      await ch.untrack();
    } catch {
      /* ignore */
    }
    await supabase().removeChannel(ch);
  }
}

export function randomPeerId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
