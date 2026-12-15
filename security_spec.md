# Firestore Security Specification — Sổ Ngân Hàng Pro (Dual-Mode Project `Bank`)

## 1. Data Invariants & Master Source of Truth
1. **Master Authorization Gate (`/allowedUsers/{emailLower}`):**
   - Only authenticated users with `request.auth.token.email_verified == true` AND either:
     - Bootstrapped owner admin (`thongbao.khaithue@gmail.com`), OR
     - An existing document `/allowedUsers/{request.auth.token.email.lower()}` with `active == true`
     may read or write any company or accounting subcollection.
   - Revoking (`active: false`) or deleting `/allowedUsers/{emailLower}` instantaneously revokes access to ALL companies and all 4 subcollections.
2. **PII Isolation on `/allowedUsers/{emailLower}`:**
   - Non-admin users may ONLY `get` their own document (`authEmail() == emailLower`) to verify authorization.
   - Only `isAdmin()` may `list`, `create`, `update`, or `delete` documents in `/allowedUsers`.
   - Non-admin users can NEVER self-register or escalate `role` to `'admin'`.
3. **Parent-Child Master Gate (`/companies/{companyId}/**`):**
   - No `bankAccount`, `partner`, `mappingRule`, or `reconciliationLog` may be created without an existing parent `/companies/{companyId}` (`exists(...)`).
   - Every child document must enforce `incoming().companyId == companyId` and `incoming().id == {docId}`.
4. **Temporal Integrity & Immutability:**
   - All `createdAt` fields must strictly equal `request.time` on `create` and remain immutable on `update`.
   - All `updatedAt` fields must strictly equal `request.time` on `create` and `update`.
   - `reconciliationLogs` are append-only (no `update` allowed by non-admin or client mutations).
5. **Volumetric & Path Hardening:**
   - Every string enforces `.size()` limits verbatim from `firebase-blueprint.json`.
   - Every document ID path variable matches `isValidId` (`^[a-zA-Z0-9_-]{1,128}$`) or `isValidEmailId` (`^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$`).

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Unverified Email Spoof:** Authenticated user with `email: "thongbao.khaithue@gmail.com"`, `email_verified: false` reading `/companies/comp-1`.
2. **Unauthorized Gmail Access:** Verified Gmail `stranger@gmail.com` not in `/allowedUsers` attempting to read `/companies/comp-1`.
3. **Deactivated Member Access:** Verified Gmail `suspended@gmail.com` in `/allowedUsers` with `active: false` attempting to list `/companies`.
4. **Self-Privilege Escalation:** Verified `member@gmail.com` (`role: "member"`) attempting to update `/allowedUsers/member@gmail.com` with `{ role: "admin" }`.
5. **PII Scraping on `allowedUsers`:** Verified `member@gmail.com` attempting `list` on `/allowedUsers` or `get` on `/allowedUsers/other@gmail.com`.
6. **Shadow Field Injection on Company:** Active member creating `/companies/comp-1` with ghost field `{ ..., isSuperVerified: true }`.
7. **Client Timestamp Forgery:** Active member creating `/companies/comp-1` with client-forged `createdAt` not equal to `request.time`.
8. **Immutable `createdAt` Tampering:** Active member updating `/companies/comp-1` with modified `createdAt`.
9. **Orphaned Subcollection Write:** Active member creating `/companies/non-existent-company/partners/p-1`.
10. **Cross-Company ID Spoofing:** Active member creating `/companies/comp-1/partners/p-1` with `{ companyId: "comp-2", ... }`.
11. **Value / Size Poisoning:** Active member updating `/companies/comp-1/partners/p-1` with `tenDoiTuong` of 500 chars (> max 300) or invalid `loai: "INVALID"`.
12. **Log Tampering:** Active member attempting to `update` an existing `/companies/comp-1/reconciliationLogs/log-1`.
