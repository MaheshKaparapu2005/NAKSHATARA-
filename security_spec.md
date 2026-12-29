# Firestore Security Specification (NAKSHATARA AI)

## Data Invariants
1. **Default Deny**: All unmatched paths deny read and write access.
2. **PII Isolation**: `/users/{userId}` may only be read or updated by the owning verified user (`request.auth.uid == userId`) or a verified Admin.
3. **No Self-Assigned Privileges**: Users cannot create or mutate `portal` to `'admin'` or `'hr'` or write to `/admins/{userId}`.
4. **Master Gate on Decisions**: `/interviews/{recordingId}/decisions/{decisionId}` verifies parent interview existence via `exists(...)` and restricts creation to verified Admins (`isAdmin()`).
5. **Recipient-Isolated Notifications**: `/notifications/{notificationId}` list/get queries strictly require `resource.data.recipientUid == request.auth.uid || isAdmin()`.
6. **Temporal & Immutability Integrity**: `createdAt` must equal `request.time` on create and remain unchanged on update; `updatedAt` must equal `request.time` on update.

## Dirty Dozen Adversarial Payloads (all must return PERMISSION_DENIED)
1. Shadow field on user create: `{ uid, displayName, email, portal: 'candidate', isVerified: true }`
2. Privilege escalation on user create: `{ uid, displayName, email, portal: 'admin' }`
3. Role mutation on user update: `{ portal: 'admin', updatedAt: serverTimestamp }`
4. Unverified email spoofing as admin: `auth.token.email == '23na1a5451.lingayas@limat.edu.in', email_verified == false`
5. Cross-user PII read: `GET /users/other_uid` as non-admin
6. Oversized document ID poisoning: `GET /interviews/${'a'.repeat(250)}`
7. Forged ownerUid on interview create: `{ ownerUid: 'victim_uid', ... }`
8. Terminal state overwrite: updating `/interviews/{id}` once `status == 'archived'` as non-admin
9. Out-of-range score poisoning: `{ overallScore: 999 }`
10. Orphaned decision without parent interview: `CREATE /interviews/nonexistent/decisions/dec_1`
11. Blanket notification scraping: `LIST /notifications` without `where('recipientUid', '==', auth.uid)`
12. Client timestamp spoofing: `{ createdAt: '2020-01-01T00:00:00Z' }` instead of `request.time`
