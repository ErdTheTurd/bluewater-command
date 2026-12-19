/**
 * One WebRTC peer link with dual data channels (reliable control + unreliable game)
 * and ICE exchange over RoomChannel, falling back to Realtime relay when direct ICE
 * cannot connect (e.g. symmetric NATs without TURN).
 */

import { ICE_SERVERS, NET } from './config';
import type { RoomChannel, SignalEnvelope } from './signaling';
import { PROTOCOL_VERSION, decodeMessage, encodeMessage, type NetMessage } from './protocol';

export type LinkPath = 'direct' | 'relay' | 'none';

export interface WebrtcLinkHandlers {
  onOpen?: (path: LinkPath) => void;
  onClose?: () => void;
  onMessage?: (msg: NetMessage) => void;
  onPath?: (path: LinkPath) => void;
}

const CTRL_LABEL = 'bwc-control';
const GAME_LABEL = 'bwc-game';

export class WebrtcLink {
  readonly remoteId: string;
  private pc: RTCPeerConnection | null = null;
  private ctrlDc: RTCDataChannel | null = null;
  private gameDc: RTCDataChannel | null = null;
  private path: LinkPath = 'none';
  private readonly room: RoomChannel;
  private readonly handlers: WebrtcLinkHandlers;
  private readonly polite: boolean;
  private makingOffer = false;
  private ignoreOffer = false;
  private closed = false;
  private fallbackTimer = 0;
  private iceQueue: RTCIceCandidateInit[] = [];

  constructor(
    remoteId: string,
    room: RoomChannel,
    opts: { polite: boolean; handlers?: WebrtcLinkHandlers },
  ) {
    this.remoteId = remoteId;
    this.room = room;
    this.polite = opts.polite;
    this.handlers = opts.handlers ?? {};
  }

  get connectionPath(): LinkPath {
    return this.path;
  }

  async startAsHost(): Promise<void> {
    this.ensurePc();
    this.ctrlDc = this.pc!.createDataChannel(CTRL_LABEL, { ordered: true });
    this.gameDc = this.pc!.createDataChannel(GAME_LABEL, { ordered: false, maxRetransmits: 0 });
    this.wireDc(this.ctrlDc, true);
    this.wireDc(this.gameDc, false);
    await this.negotiate();
    this.armFallback();
  }

  /** Client waits for host offer; still create PC so ICE can be staged. */
  prepareAsClient(): void {
    this.ensurePc();
    this.armFallback();
  }

  private ensurePc(): void {
    if (this.pc) return;
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.pc = pc;
    pc.onicecandidate = (ev) => {
      if (!ev.candidate || this.closed) return;
      void this.room.send({
        kind: 'ice',
        to: this.remoteId,
        payload: JSON.stringify(ev.candidate.toJSON()),
      });
    };
    pc.onconnectionstatechange = () => {
      if (
        pc.connectionState === 'failed' ||
        pc.connectionState === 'disconnected' ||
        pc.connectionState === 'closed'
      ) {
        if (this.path === 'direct') this.useRelay();
      }
    };
    pc.ondatachannel = (ev) => {
      const ch = ev.channel;
      if (ch.label === GAME_LABEL) {
        this.gameDc = ch;
        this.wireDc(ch, false);
      } else {
        this.ctrlDc = ch;
        this.wireDc(ch, true);
      }
    };
  }

  private wireDc(dc: RTCDataChannel, isControl: boolean): void {
    dc.binaryType = 'arraybuffer';
    dc.onopen = () => {
      if (isControl) {
        this.setPath('direct');
        window.clearTimeout(this.fallbackTimer);
        this.handlers.onOpen?.('direct');
      }
    };
    dc.onclose = () => {
      if (isControl) {
        if (this.path === 'direct') this.useRelay();
        this.handlers.onClose?.();
      }
    };
    dc.onmessage = (ev) => {
      const raw = typeof ev.data === 'string' ? ev.data : new TextDecoder().decode(ev.data);
      const msg = decodeMessage(raw);
      if (msg) this.handlers.onMessage?.(msg);
    };
  }

  private async negotiate(): Promise<void> {
    if (!this.pc) return;
    try {
      this.makingOffer = true;
      await this.pc.setLocalDescription(await this.pc.createOffer());
      await this.room.send({
        kind: 'offer',
        to: this.remoteId,
        payload: JSON.stringify(this.pc.localDescription),
      });
    } finally {
      this.makingOffer = false;
    }
  }

  async handleSignal(env: SignalEnvelope): Promise<void> {
    if (this.closed || env.from !== this.remoteId) return;
    this.ensurePc();
    const pc = this.pc!;
    if (env.kind === 'offer' && typeof env.payload === 'string') {
      const offer = JSON.parse(env.payload) as RTCSessionDescriptionInit;
      const readyForOffer =
        !this.makingOffer && (pc.signalingState === 'stable' || this.polite);
      this.ignoreOffer = !readyForOffer;
      if (this.ignoreOffer) return;
      await pc.setRemoteDescription(offer);
      await this.flushIce();
      await pc.setLocalDescription(await pc.createAnswer());
      await this.room.send({
        kind: 'answer',
        to: this.remoteId,
        payload: JSON.stringify(pc.localDescription),
      });
    } else if (env.kind === 'answer' && typeof env.payload === 'string') {
      if (pc.signalingState === 'have-local-offer') {
        const answer = JSON.parse(env.payload) as RTCSessionDescriptionInit;
        await pc.setRemoteDescription(answer);
        await this.flushIce();
      }
    } else if (env.kind === 'ice' && typeof env.payload === 'string') {
      const cand = JSON.parse(env.payload) as RTCIceCandidateInit;
      if (pc.remoteDescription) {
        try {
          await pc.addIceCandidate(cand);
        } catch {
          /* glare */
        }
      } else {
        this.iceQueue.push(cand);
      }
    } else if (env.kind === 'relay' && env.payload) {
      // Always deliver relay messages so messages in flight during direct cutover are never dropped.
      if (this.path === 'none') this.setPath('relay');
      const msg =
        typeof env.payload === 'string'
          ? decodeMessage(env.payload)
          : env.payload.v === PROTOCOL_VERSION && typeof env.payload.kind === 'string'
            ? env.payload
            : null;
      if (msg) this.handlers.onMessage?.(msg);
    } else if (env.kind === 'leave') {
      this.close();
    }
  }

  private async flushIce(): Promise<void> {
    if (!this.pc) return;
    const queued = this.iceQueue.splice(0);
    for (const c of queued) {
      try {
        await this.pc.addIceCandidate(c);
      } catch {
        /* ignore */
      }
    }
  }

  private armFallback(): void {
    window.clearTimeout(this.fallbackTimer);
    this.fallbackTimer = window.setTimeout(() => {
      if (this.path === 'none') this.useRelay();
    }, NET.webrtcTimeoutMs);
  }

  useRelay(): void {
    if (this.closed) return;
    this.setPath('relay');
    this.handlers.onOpen?.('relay');
  }

  private setPath(path: LinkPath): void {
    if (this.path === path) return;
    this.path = path;
    this.handlers.onPath?.(path);
  }

  send(msg: NetMessage, reliable = true, preEncoded?: string): void {
    if (this.closed) return;
    if (this.path === 'direct') {
      const dc =
        !reliable && this.gameDc && this.gameDc.readyState === 'open'
          ? this.gameDc
          : this.ctrlDc;
      if (dc && dc.readyState === 'open') {
        try {
          // Drop unreliable packets if >16KB is already queued so stale deltas never cause bufferbloat.
          if (!reliable && dc.bufferedAmount > 16 * 1024) return;
          dc.send(preEncoded ?? encodeMessage(msg));
          return;
        } catch {
          this.useRelay();
        }
      }
    }
    void this.room.relay(msg, this.remoteId);
  }

  close(): void {
    this.closed = true;
    window.clearTimeout(this.fallbackTimer);
    try {
      this.ctrlDc?.close();
    } catch {
      /* ignore */
    }
    try {
      this.gameDc?.close();
    } catch {
      /* ignore */
    }
    try {
      this.pc?.close();
    } catch {
      /* ignore */
    }
    this.ctrlDc = null;
    this.gameDc = null;
    this.pc = null;
    this.path = 'none';
  }
}
