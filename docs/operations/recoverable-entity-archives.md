# Recoverable entity archives

Only the configured Nexus Super Administrator can archive or restore parents, learners and employees. Each removal requires a centred confirmation, an official reason and explicit acknowledgement. Backend routes also require ARCHIVER, so an obsolete client cannot silently delete a record.

Archives and restoration is available from the SuperAdmin menu and each people directory. New archives support precise search, restoration and resumption after interrupted requests. Earlier learner archive tools remain under Historical learner archives.

Nexus retains a versioned recovery state and append-only operation events. Orbit retains canonical records, family/class relationships and external links, marks the identity inaccessible through its existing deletion policy, and excludes it from active directory projections. Academic and financial history is never deleted by this workflow.

Savanex signs a read-only source snapshot before changing active flags. A predetermined archive timestamp makes retries idempotent even when the reply is lost. Restoration preserves original source flags, passwords, access codes, roles and independent access blocks; stale source modifications or changed authority require review and are never overwritten. Keep previous Django signing keys in SECRET_KEY_FALLBACKS during key rotation until outstanding archive contexts have been migrated.

Nexus revokes refresh sessions, preserves gradebooks, grades, reports and official portraits, removes active memberships while archived, and restores saved family links. Course enrollments are restored automatically only within the same published academic year and for courses that still exist; other memberships remain in the recovery record for current-placement review. Independent blocks added after archival remain effective.

Concurrent duplicate operations share their existing result. Conflicting archive/restore operations receive a clear conflict response. Interrupted archives remain visible with Resume; interrupted restorations can be retried.

Deployment changes Nexus API/Web, Orbit API and Savanex API only, in that dependency order (Savanex, Orbit, Nexus API, Nexus Web). It adds no database migration and never provisions or resets an institutional credential. Existing issued documents, historical archives and application-specific credentials are retained.

A teacher's later course resubmission excludes archived/terminal learners from withdrawal reconciliation. Their earlier official grades and report cards remain intact; withdrawals of active learners retain the existing correction behavior. Ordered learner locks coordinate this check with archival.

The new UI submits explicit POST /entity-archives actions, never legacy destructive DELETE requests. An older backend therefore refuses the new workflow instead of physically deleting a record during a mixed-version deployment. Legacy deletion URLs are also guarded and use reversible archival on the updated API.
