/**
 * Networking for Bluewater Command.
 *
 * Solo: LocalTransport.
 * Online: P2PTransport (WebRTC + Supabase Realtime signaling/relay) via MatchSession.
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
  LobbyMsg,
  StartMsg,
  AssignMsg,
  WorldCmdMsg,
  TeamModeMsg,
  NetEventTuple,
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

export {
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
  CHANNEL_PREFIX,
  ROOM_CHANNEL_PREFIX,
  ICE_SERVERS,
  NET,
  ROOM_CAPACITY,
  makeRoomCode,
  normalizeRoomCode,
} from './config';

export { P2PTransport } from './p2pTransport';
export { MatchSession } from './session';
export type { MatchMode, Seat, SessionStatus, SessionHandlers } from './session';
export { applySnapshot, applyDelta, worldFromSnapshot } from './apply';
export { RoomChannel, randomPeerId, roomChannelName } from './signaling';
