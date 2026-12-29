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

## 3. Team Workspace Invariants & Attack Payloads

### Data Invariants
1. **Verified Auth & Membership Gate**: Every read/write inside `/workspaces/{workspaceId}` requires `isVerifiedUser()` (`email_verified == true`) and membership verification via `/workspaces/{workspaceId}/members/{request.auth.uid}` or parent `ownerId`.
2. **Zero-PII Members**: `/workspaces/{workspaceId}/members/{memberId}` stores only `uid`, `workspaceId`, `displayName`, optional `photoURL`, `role`, optional `inviteCodeUsed`, `createdAt`, `updatedAt`. `email` is explicitly forbidden by `hasOnly`.
3. **Hardened Invite Flow**: `/workspaceInvites/{inviteCode}` forbids `list` (`allow list: if false`) and allows exact `get` only to verified users. Self-joining `/workspaces/{workspaceId}/members/{uid}` requires a valid `inviteCodeUsed` that resolves via `exists()`/`get()` to the same `workspaceId` and strictly forces `role == 'editor'`.
4. **Immutable Ownership & Timestamps**: `workspaceId`, `ownerId`, `createdAt`, and member `uid` are immutable. Every write enforces `updatedAt == request.time` (`createdAt == request.time` on create).
5. **No Privilege Escalation or Cross-Tenant Scraping**: Only the workspace `owner` can rotate invite codes, change member roles (`editor` ↔ `viewer`), remove other members, or delete the workspace. `owner` role cannot be forged during self-join or assigned to another member. `/workspaces` `list` is restricted to `ownerId == request.auth.uid`.
6. **Private Per-User Index**: `/users/{userId}/workspaces/{workspaceId}` is strictly readable/writable only by `request.auth.uid == userId` and requires matching membership role via `getAfter` on creation.
7. **Bounded State Payloads**: `/workspaces/{workspaceId}/state/current` only allows `stateId == 'current'`, requires `owner` or `editor` role to write, bounds `teams <= 64`, `players <= 320`, `fixtures <= 128`, forbids arbitrary shadow keys, and strips `data:` base64 URLs client-side.

### Team Workspace Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unverified Self-Join**: Join `/workspaces/ws-1/members/{uid}` with `email_verified: false`.
2. **Invite-Code Bypass**: Create `/workspaces/ws-1/members/{uid}` with no `inviteCodeUsed` or a mismatched/expired invite code.
3. **Self-Promotion to Owner**: Self-join `/workspaces/ws-1/members/{uid}` with `role: "owner"`.
4. **Editor Role Escalation**: Update own `/workspaces/ws-1/members/{uid}` from `editor` to `owner` (or viewer updating self to `editor`).
5. **Cross-Workspace State Tampering**: Write `/workspaces/ws-2/state/current` as a member of `ws-1` only.
6. **Viewer State Write**: Update `/workspaces/ws-1/state/current` as a `viewer`.
7. **Invite Scraping**: `list` `/workspaceInvites` or `list` `/workspaces` without `ownerId == uid`.
8. **Member PII Injection**: Write `email: "user@example.com"` into `/workspaces/ws-1/members/{uid}`.
9. **Spoofed User Index**: Write `/users/{victimUid}/workspaces/ws-1` or create `/users/{myUid}/workspaces/ws-nonmember` with `role: "owner"` when not a member.
10. **Invite Hijack**: Create `/workspaceInvites/fake-code` pointing to a workspace owned by another user.
11. **Oversized State Poisoning**: Write `/workspaces/ws-1/state/current` with `teams` > 64 entries, `hudMode: "INVALID"`, or `updatedByUid != request.auth.uid`.
12. **Non-Current State Doc**: Write `/workspaces/ws-1/state/backup` instead of `/state/current`.
13. **Email Invite Hijack**: Read/accept `/emailInvites/victim@example.com/invites/ws-1` as an attacker or unverified user.
14. **Email Invite Role Escalation**: Accept an email invite created with `role: "viewer"` while writing `role: "editor"` or `"owner"` on `/members/{uid}`.
15. **Forged Pending Invite**: Create `/workspaces/ws-1/pendingInvites/alice@example.com` or `/emailInvites/alice@example.com/invites/ws-1` as a non-owner.
16. **Presence Timestamp Spoofing**: Update `lastActiveAt` on another member's doc or to a forged past/future client timestamp.

## 4. Workspace Cloud Files & Chunks Invariants & Attack Payloads

### Data Invariants
1. **Workspace Membership Master Gate**: Every `get`/`list` on `/workspaces/{workspaceId}/files/{fileId}` and `/chunks/{chunkId}` requires `isVerifiedUser()` AND `(isWorkspaceOwner(workspaceId) || isWorkspaceMember(workspaceId))`. Revoking membership immediately revokes access to all workspace files and chunks.
2. **Editor/Owner Write Gate**: Every `create`, `update`, and `delete` on `/files/{fileId}` and `/chunks/{chunkId}` requires `isWorkspaceEditor(workspaceId)` (`owner` or `editor`). Viewers are strictly read-only.
3. **Path Traversal & Boundary Protection**: `uploadPath` MUST match `^/uploads/[a-zA-Z0-9._/-]+$`, be `10..260` characters, and strictly reject `..`. File `sizeBytes` is bounded `1..15728640` (15 MiB), `chunkCount` is bounded `1..32`, `chunkIndex` is bounded `0..31`, and each chunk `dataBase64` is bounded `1..720000` characters.
4. **Immutable Path & Identity Integrity**: `fileId`, `workspaceId`, `uploadPath`, and `createdAt` on manifests (and `chunkId`, `fileId`, `workspaceId`, `chunkIndex` on chunks) are immutable after creation. `uploadedByUid` MUST equal `request.auth.uid`, and timestamps MUST equal `request.time`.

### Workspace Cloud Files Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Non-Member File Read/List**: Read or list `/workspaces/ws-1/files` or `/workspaces/ws-1/files/f_abc/chunks` as an outsider.
2. **Viewer File Upload/Delete**: Create, update, or delete a file or chunk in `/workspaces/ws-1/files` while holding `role: "viewer"`.
3. **Path Traversal Injection**: Create `/workspaces/ws-1/files/f_evil` with `uploadPath: "/uploads/../../etc/passwd"`.
4. **Oversized Chunk / Denial-of-Wallet**: Write a chunk with `dataBase64.size() > 720000`, `chunkIndex: 99`, or `chunkId: "badchunk"`.
5. **Shadow Field Injection**: Create or update a file manifest or chunk with an unlisted ghost field like `isPublic: true`.
6. **Uploader Identity Spoofing**: Create a file or chunk with `uploadedByUid: "victim-uid"` != `request.auth.uid`.
7. **Immutable Upload Path Mutation**: Update an existing file manifest attempting to change `uploadPath` or `createdAt`.
8. **Audio Config Type Poisoning**: Update `/workspaces/ws-1/state/current` setting `audioConfig: "not-a-map"` or `syncedFileCount: 9999`.


