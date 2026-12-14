# Patrimoine: exclusive owner and manager access

Only the configured canonical Nexus Super Administrator may obtain an Assets delegation or launch ticket. School roles, including Principal, Senior Teacher and existing asset-role grants, do not authorize entry. Assets independently revalidates this restriction on every request and periodically clears a revoked browser workspace.

The dedicated manager is a singleton per institution in the Assets database. Email and password are independent from Nexus, Orbit, Kitchen and EduPay. Passwords use salted scrypt (N=131072, r=8, p=1), bounded concurrency, per-IP/identifier limits and persistent account lockout. Public responses and audit records never contain password hashes. Self-service changes require the current password. SuperAdmin may update, suspend, unlock or reset the manager with confirmation and an audit reason; changes revoke all manager sessions. General role granting is disabled.

Custodians remain official Nexus recipients without receiving application access. An authorized officer may record physical assignment/transfer receipt only after explicit identity, asset and recipient checks and selection of a signed attachment on the same request. Recipient and recording officer remain distinct in the immutable audit. Independent approval and transfer-reception checks remain enforced. Nexus custody notices do not link unauthorized recipients into Assets.

The FR/EN illustrated guides describe this policy and the two account-management screens.

Validation: six Nexus role-policy tests and full backend TypeScript check; 22 HTTP authentication/session/credential cases; four documented custody receipt cases; 30 existing transactional business cases; actual Nexus-adapter role rejection and responsive FR/EN browser flows.

Deployment scope: Nexus API Assets adapter plus Assets API/Web, one additive Assets ManagerAccount migration, explicit runtime table grants and dedicated-manager provisioning. Keep all other images unchanged. Use a fresh Assets encrypted backup before migration. Provision only with a private credential JSON, MANAGER_CREDENTIAL_FILE, and the explicit --apply flag. Provisioning never overwrites an existing manager and revokes historical Assets grants, sessions and launch tickets once on creation. Grant SELECT/INSERT/UPDATE/DELETE on ManagerAccount to the existing asset_runtime database role after applying the owner-run migration; retain append-only AuditEvent permissions. No Nexus password route, credential record or role is changed.

The public document fingerprint verification page remains available without disclosing private asset records.
