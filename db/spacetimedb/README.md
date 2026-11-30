# CodenGames SpacetimeDB Setup (https://spacetimedb.com/)

SpacetimeDB dient in CodenGames als schnelle Echtzeit-Spiele-Datenbank & Live-Übertragung (neben Bluetooth / WLAN-LAN P2P, Supabase und Firebase-Fallback).

## Einrichtung in 3 Schritten
1. SpacetimeDB CLI installieren & einloggen:
   ```bash
   curl -sSf https://install.spacetimedb.com | sh
   spacetime login
   ```
2. Modul `db/spacetimedb` auf Maincloud veröffentlichen:
   ```bash
   spacetime publish codengames --project-path db/spacetimedb --server maincloud
   ```
3. Umgebungsvariablen in Vercel / `.env` setzen:
   ```env
   SPACETIMEDB_URL=https://maincloud.spacetimedb.com
   SPACETIMEDB_MODULE=codengames
   # Optional:
   # SPACETIMEDB_TOKEN=<dein-token>
   ```
Danach im CodenGames **Owner-Dashboard** auf **„SpacetimeDB prüfen“** klicken – Spiele-Sync & Live-Übertragung über SpacetimeDB sind sofort aktiv!
