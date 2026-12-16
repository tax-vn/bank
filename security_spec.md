# Firestore Security Specification — Sổ Ngân Hàng Pro (Dual-Mode Project `Bank`)

## 1. Data Invariants & Master Source of Truth
1. **Master Authorization Gate (`/allowedUsers/{emailLower}`):**
   - Only authenticated users with `request.auth.token.email_verified == true` AND either:
     - Bootstrapped owner admin (`thongbao.khaithue@gmail.com`), OR
     - An existing document `/allowedUsers/{request.auth.token.email.lower()}` with `active == true`
     may read or write any company or accounting subcollection.
   - Revoking (`active: false`) or deleting `/allowedUsers/{emailLower}` instantaneously revokes access to ALL companies and all 4 subcollections.
2. **Per-Creator Data Isolation & Admin Delegation (`/companies/{companyId}`):**
   - Every newly created company MUST set `createdBy == authEmail()` and `sharedWith == []`.
   - **`admin`**: may read, list, update (including `sharedWith` and `createdBy` ownership transfer), and delete any company.
   - **`member`**: may ONLY `get` or `list` companies where `createdBy == authEmail()` OR `authEmail() in sharedWith`. Unfiltered `list` queries by members are rejected by Firestore rules.
   - **`member`** may ONLY update company metadata (`mst`, `tenCongTy`, `tenVietTat`, `cheDoKeToan`, `updatedAt`) or delete a company if they are the `createdBy` owner, and can NEVER modify `createdBy`, `createdByName`, or `sharedWith`.
3. **PII Isolation on `/allowedUsers/{emailLower}`:**
   - Non-admin users may ONLY `get` their own document (`authEmail() == emailLower`) to verify authorization.
   - Only `isAdmin()` may `list`, `create`, `update`, or `delete` documents in `/allowedUsers`.
   - Non-admin users can NEVER self-register or escalate `role` to `'admin'`.
4. **Parent-Child Master Gate (`/companies/{companyId}/**`):**
   - Access to `bankAccounts`, `partners`, `mappingRules`, and `reconciliationLogs` requires `canAccessCompanyById(companyId)` (verifying parent company exists AND caller is Admin, owner, or in `sharedWith`).
   - Revoking a member from `sharedWith` instantaneously revokes access to all 4 subcollections.
   - Every child document enforces `incoming().companyId == companyId` and `incoming().id == {docId}`.
5. **PII-Free MST Uniqueness Lock (`/companyMstRegistry/{mstKey}`):**
   - Contains only `{ mst, companyId, createdAt }` (no email or company name).
   - `allow list: if false;` prevents enumeration.
   - `allow create` requires atomic batch creation/ownership of `/companies/{companyId}` (`existsAfter` + `getAfter`).
   - `allow delete` requires Admin or owner of the linked company.
6. **Temporal Integrity, Immutability & Volumetric Hardening:**
   - All `createdAt` fields strictly equal `request.time` on `create` and remain immutable on `update`.
   - All `updatedAt` fields strictly equal `request.time` on `create` and `update`.
   - `reconciliationLogs` are append-only (`allow update: if false`).
   - Every string enforces `.size()` limits verbatim from `firebase-blueprint.json`; `sharedWith` is bounded to max 100 elements.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Unverified Email Spoof:** Authenticated user with `email: "thongbao.khaithue@gmail.com"`, `email_verified: false` reading `/companies/comp-1`.
2. **Unauthorized Gmail Access:** Verified Gmail `stranger@gmail.com` not in `/allowedUsers` attempting to read `/companies/comp-1`.
3. **Deactivated Member Access:** Verified Gmail `suspended@gmail.com` in `/allowedUsers` with `active: false` attempting to list `/companies`.
4. **Self-Privilege Escalation:** Verified `member@gmail.com` (`role: "member"`) attempting to update `/allowedUsers/member@gmail.com` with `{ role: "admin" }`.
5. **PII Scraping on `allowedUsers`:** Verified `member@gmail.com` attempting `list` on `/allowedUsers` or `get` on `/allowedUsers/other@gmail.com`.
6. **Cross-Member Company Read & Subcollection Leak:** Verified `member2@gmail.com` attempting to read `/companies/comp-owned-by-member1` or `/companies/comp-owned-by-member1/partners/p-1` without being in `sharedWith`.
7. **Member Self-Sharing / Ownership Hijack:** Verified `member1@gmail.com` attempting to update `/companies/comp-1` with modified `sharedWith` or `createdBy`, or creating a company with `createdBy: "member2@gmail.com"`.
8. **Shared Member Deleting Owner's Company:** Verified `member2@gmail.com` (in `sharedWith` but not `createdBy`) attempting to `delete` `/companies/comp-1`.
9. **Shadow Field Injection on Company:** Active member creating `/companies/comp-shadow` with ghost field `{ ..., isSuperVerified: true }`.
10. **Orphaned Subcollection & Cross-Company ID Spoofing:** Active member creating `/companies/non-existent-company/partners/p-1` or setting `companyId: "comp-2"` under `/companies/comp-1/partners/p-2`.
11. **Value / Size Poisoning:** Active member updating `/companies/comp-1/partners/p-1` with `tenDoiTuong` of 450 chars (> max 300) or invalid `loai: "INVALID"`.
12. **Log Tampering & MST Registry Enumeration:** Active member attempting to `update` `/companies/comp-1/reconciliationLogs/log-1` or `list` `/companyMstRegistry`.
