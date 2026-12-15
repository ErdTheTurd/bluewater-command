/**
 * One WebRTC data-channel link to a peer, with ICE exchange over RoomChannel.
 */

import { ICE_SERVERS, NET } from './config';
import type { RoomChannel, SignalEnvelope } from './signaling';
import { decodeMessage, encodeMessage, type NetMessage } from './protocol';

export type LinkPath = 'direct' | 'relay' | 'none';

export interface WebrtcLinkHandlers {
  onOpen?: (path: LinkPath) => void;
  onClose?: () => void;
  onMessage?: (msg: NetMessage) => void;
  onPath?: (path: LinkPath) => void;
}

export class WebrtcLink {
  readonly remoteId: string;
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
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
    this.dc = this.pc!.createDataChannel('bwc-game', { ordered: true });
    this.wireDc(this.dc);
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
      if (pc.connectionState === 'connected') {
        this.setPath('direct');
        window.clearTimeout(this.fallbackTimer);
      } else if (
        pc.connectionState === 'failed' ||
        pc.connectionState === 'disconnected' ||
        pc.connectionState === 'closed'
      ) {
        if (this.path === 'direct') this.useRelay();
      }
    };
    pc.ondatachannel = (ev) => {
      this.dc = ev.channel;
      this.wireDc(this.dc);
    };
  }

  private wireDc(dc: RTCDataChannel): void {
    dc.binaryType = 'arraybuffer';
    dc.onopen = () => {
      this.setPath('direct');
      window.clearTimeout(this.fallbackTimer);
      this.handlers.onOpen?.('direct');
    };
    dc.onclose = () => {
      if (this.path === 'direct') this.useRelay();
      this.handlers.onClose?.();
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
    if (env.kind === 'offer' && env.payload) {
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
    } else if (env.kind === 'answer' && env.payload) {
      const answer = JSON.parse(env.payload) as RTCSessionDescriptionInit;
      await pc.setRemoteDescription(answer);
      await this.flushIce();
    } else if (env.kind === 'ice' && env.payload) {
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
      // Host/client may deliver game traffic over Realtime while ICE is pending.
      if (this.path !== 'direct') {
        this.setPath('relay');
        const msg = decodeMessage(env.payload);
        if (msg) this.handlers.onMessage?.(msg);
      }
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
      if (this.path === 'none' || this.path === 'relay') this.useRelay();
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

  send(msg: NetMessage): void {
    if (this.closed) return;
    const raw = encodeMessage(msg);
    if (this.path === 'direct' && this.dc && this.dc.readyState === 'open') {
      try {
        this.dc.send(raw);
        return;
      } catch {
        this.useRelay();
      }
    }
    void this.room.relay(msg, this.remoteId);
  }

  close(): void {
    this.closed = true;
    window.clearTimeout(this.fallbackTimer);
    try {
      this.dc?.close();
    } catch {
      /* ignore */
    }
    try {
      this.pc?.close();
    } catch {
      /* ignore */
    }
    this.dc = null;
    this.pc = null;
    this.path = 'none';
  }
}
