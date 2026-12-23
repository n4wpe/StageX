# StageX Cloud Broadcast Rooms — Security Specification (Phase 0)

## 1. Data Invariants
1. **Room Ownership Integrity**: A room at `/rooms/{roomId}` can only be created by a verified, signed-in user whose `request.auth.uid` equals `room.ownerId`. `ownerId`, `roomId`, and `createdAt` are immutable after creation.
2. **Secret Isolation (Master Gate)**: Ingest credentials at `/rooms/{roomId}/secrets/{secretId}` (containing `gsiToken`) can NEVER be read or written by anyone other than the verified owner of the parent `/rooms/{roomId}` document (checked via `get()` on the parent room).
3. **Config Ownership & Public Read-Only Hydration**: Saved broadcast snapshots at `/rooms/{roomId}/config/{configId}` can be read via `get` by OBS Browser Sources and remote casters who possess the exact `roomId`, but can ONLY be created, updated, or deleted by the verified owner of the parent `/rooms/{roomId}` document.
4. **No Collection Scraping (`list` enforcement)**:
   - `/rooms`: `allow list` strictly requires `isVerifiedUser() && resource.data.ownerId == request.auth.uid`. Unauthenticated or cross-user list queries are rejected.
   - `/rooms/{roomId}/secrets`: `allow list` is denied (`false`); owners read only `/rooms/{roomId}/secrets/ingest` via `get`.
   - `/rooms/{roomId}/config`: `allow list` is denied (`false`); clients read only `/rooms/{roomId}/config/broadcast` via `get`.
5. **Bounded Sizes & Native Maps/Lists**: Every string enforces explicit `.size()` bounds, IDs enforce `^[a-zA-Z0-9_-]+$`, arrays (`teams <= 64`, `players <= 320`, `fixtures <= 128`) are strictly bounded, and timestamps must equal `request.time`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Identity Spoofing on Room Create**: Create `/rooms/room-1` with `ownerId: "victim-uid"` while authenticated as `"attacker-uid"`.
2. **Shadow Field Injection on Room Create**: Create `/rooms/room-1` with valid fields plus ghost field `isAdmin: true`.
3. **Unverified Email Write**: Create `/rooms/room-1` with `email_verified: false`.
4. **ID Poisoning**: Create `/rooms/room$invalid!path` or a 200-char room ID.
5. **Immutable Field Mutation**: Update `/rooms/room-1` attempting to change `ownerId` or `createdAt` or `roomId`.
6. **Client Timestamp Forgery**: Create or update `/rooms/room-1` with a client-fabricated `updatedAt` != `request.time`.
7. **Unauthorized Room List Scraping**: Query `/rooms` without `where('ownerId', '==', uid)` or as unauthenticated user.
8. **Secret Exfiltration by Caster/Non-Owner**: `get` `/rooms/room-1/secrets/ingest` as unauthenticated user or non-owner signed-in user.
9. **Orphaned Secret Creation**: Create `/rooms/nonexistent/secrets/ingest` when parent `/rooms/nonexistent` does not exist.
10. **Cross-User Config Tampering**: Update `/rooms/room-1/config/broadcast` as a signed-in user who does not own `/rooms/room-1`.
11. **Value Poisoning on Config Update**: Update `/rooms/room-1/config/broadcast` setting `hudMode: "HACKED"` or `teams: "not-a-list"` or `teams` with > 64 entries.
12. **Secret Token Weak/Oversized Value**: Write `/rooms/room-1/secrets/ingest` with `gsiToken: "short"` (< 16 chars) or invalid characters (`"abc;drop"`).
