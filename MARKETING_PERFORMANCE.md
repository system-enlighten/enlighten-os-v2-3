# Marketing / Meetings & Incentives

2027 pilot for a single Marketing member. The Supabase API, web UI and migration belong together. Starts from GitHub main c9ec1d3 including the scheduled agent work. No scheduler, reminder, deployment or sign-in settings change. Separate unpublished working copies are not part of this source tree.

## Release and verification

1. Merge the feature commit onto the current deployment branch and retain newer work. Apply supabase/migrations/202701010043_marketing_performance.sql to the matching Supabase environment. This adds a private, versioned ledger. Use the existing server-side database role and operational writes setting. No Apps Script deployment is needed.
2. Deploy API and web app together. In Marketing → Meetings & Incentives, the system administrator selects the verified active Marketing account and the agreed first paid month. The fixed fee covers a full month. Check the email carefully before confirming. No personal account is preselected. Changing the assignment later requires administrative database review.
3. In staging test a different user, the member and the administrator. The member can log activity against existing relationships and complete follow-ups. The work list is private and does not overwrite dates on shared prospect records. Review all pending months before reconciling. Decline errors with a reason, then record corrected activity.
4. Agree on the source before a pitch. After signing, record the project in Commissions. The founder verifies each matching Accounts receipt and its cleared consultancy component. Exclude GST, products and reimbursements. Changed or removed receipts suspend affected credits. Reverse and re-enter errors. No payments or journal writes occur.
5. Review totals each month and enter five qualitative ratings quarterly. All totals are estimates. Review exceptions manually, including prior-year relationships, unusual same-day meetings and signings or collections outside 2027. The repeat window begins on the first eligible signed appointment. This plan does not roll forward automatically.

## Verification

Run npm run build and node --test tests/*.test.mjs with ENLIGHTEN_TEST_PGLITE_MODULE pointing to the local PGlite module for database tests. Verify access on the deployment before inviting the team member. Rolling back the feature commit leaves the new ledger intact.
