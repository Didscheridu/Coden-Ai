// db/spacetimedb/src/index.ts – Offizielles SpacetimeDB-Modul für CodenGames
// Speichert Spielerprofile, Spielstände (Arena Zero, Leuchtfeuer, Mondfeger),
// Community-Chats und überträgt Echtzeit-Multiplayer-Pakete (Live-Übertragung).
//
// Deployment (einmalig auf https://spacetimedb.com):
//   spacetime login
//   spacetime publish codengames --server maincloud
import { schema, table, t } from 'spacetimedb/server';

const CgProfile = table(
  { name: 'cg_profiles', public: true },
  {
    uid: t.string().primaryKey(),
    app_name: t.string(),
    avatar_color: t.string(),
    status_text: t.string(),
    current_game: t.string(),
    stats_json: t.string(),
    updated_at: t.string()
  }
);

// Gebundener Echtzeit-Slot pro Spieler (1 State-Slot + 4 Event-Ring-Slots):
// Selbst bei 100+ gleichzeitigen Spielern wächst die Tabelle nie unbegrenzt (O(1) Update statt Scan/Delete).
const CgLivePacket = table(
  { name: 'cg_live_packets', public: true },
  {
    slot_key: t.string().primaryKey(),
    room: t.string().index('btree'),
    sender: t.string(),
    payload_json: t.string(),
    created_ms: t.u64()
  }
);

const CgMessage = table(
  { name: 'cg_messages', public: true },
  {
    id: t.string().primaryKey(),
    channel_id: t.string().index('btree'),
    sender_name: t.string(),
    sender_color: t.string(),
    body: t.string(),
    game_tag: t.string(),
    created_at: t.string()
  }
);

const spacetimedb = schema(CgProfile, CgLivePacket, CgMessage);
export default spacetimedb;

export const upsert_profile = spacetimedb.reducer(
  {
    uid: t.string(),
    app_name: t.string(),
    avatar_color: t.string(),
    status_text: t.string(),
    current_game: t.string(),
    stats_json: t.string(),
    updated_at: t.string()
  },
  (ctx, args) => {
    const existing = ctx.db.cg_profiles.uid.find(args.uid);
    if (existing) ctx.db.cg_profiles.uid.update(args);
    else ctx.db.cg_profiles.insert(args);
  }
);

export const save_stats = spacetimedb.reducer(
  { uid: t.string(), stats_json: t.string(), current_game: t.string(), updated_at: t.string() },
  (ctx, args) => {
    const existing = ctx.db.cg_profiles.uid.find(args.uid);
    if (!existing) return;
    ctx.db.cg_profiles.uid.update({
      ...existing,
      stats_json: args.stats_json,
      current_game: args.current_game,
      updated_at: args.updated_at
    });
  }
);

export const send_live_packet = spacetimedb.reducer(
  { slot_key: t.string(), room: t.string(), sender: t.string(), payload_json: t.string(), created_ms: t.u64() },
  (ctx, args) => {
    const existing = ctx.db.cg_live_packets.slot_key.find(args.slot_key);
    if (existing) ctx.db.cg_live_packets.slot_key.update(args);
    else ctx.db.cg_live_packets.insert(args);
  }
);

export const post_message = spacetimedb.reducer(
  {
    id: t.string(),
    channel_id: t.string(),
    sender_name: t.string(),
    sender_color: t.string(),
    body: t.string(),
    game_tag: t.string(),
    created_at: t.string()
  },
  (ctx, args) => {
    ctx.db.cg_messages.insert(args);
  }
);
