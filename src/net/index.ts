/**
 * Networking seam for Bluewater Command.
 *
 * v1: LocalTransport only (solo vs AI).
 * Later: WebRTC data channels + Supabase Realtime signaling/relay.
 */

export {
  PROTOCOL_VERSION,
  CHANNEL,
  encodeMessage,
  decodeMessage,
  worldToSnapshot,
  unitToTuple,
  projectileToTuple,
  unitKindCode,
  unitKindFromCode,
  projKindCode,
} from './protocol';

export type {
  NetMessage,
  SnapshotMsg,
  DeltaMsg,
  TerritoryEventMsg,
  InputMsg,
  HelloMsg,
  WelcomeMsg,
  HandoffMsg,
  PeerRole,
  UnitTuple,
  ProjectileTuple,
  FactionTuple,
} from './protocol';

export {
  LocalTransport,
  CHANNEL as TRANSPORT_CHANNEL,
  decodeMessage as decodeNetMessage,
  encodeMessage as encodeNetMessage,
} from './transport';

export type {
  NetTransport,
  NetTransportHandlers,
  TransportPeer,
  TransportState,
  TransportFactory,
  TransportFactoryOptions,
} from './transport';
