# Consolidated Supabase Preview

## Production release candidate

Studio Attendance, Team Availability, Vendor Schedule, and Payroll Machine Attendance use the same Supabase handlers in Preview and Production. Attendance and Work in Hand share a PostgreSQL transaction lock for timer starts, breaks, checkout and historical corrections. The old Apps Script attendance relay and migration 022 are unnecessary for this release. If migration 022 was already applied, reconcile any pending legacy transitions before cutover and retain the table.

Google Sign-In, Drive attachments, and the existing payroll machine file import remain. The optional private Technical Sheet image bridge writes export artifacts only. It does not store operational records. Keep mailbox polling disabled.

The latest authoritative export captured November 30 contains 23,912 rows across 73 tabs. Its SHA-256 is `aaa803eda1f2768aa98ab5835077b876bdca3366c7253b38548651d8e60126a8`. It contains two vendor invitations and zero vendor product rows. The previous 23,535-row snapshot converged after applying in a local rehearsal. The latest export was dry-run against a disposable reconstruction of the 23,078-record Preview baseline and proposed 834 inserts and 205 updates with zero conflicts. It preserves 198 historical project references and 4,152 balanced journal records. Run the actual Preview plan before approving a delta.

Live tab metadata shows the same six missing sources, including hidden tabs. The captured legacy revision stores StudioLeaveRequests, Payroll Machine Attendance, ProjectContracts and ArchitecturalLightingMilestones in the script's operational workbook. The AccountsTransactionAttachments and MomPointPhotos tabs are metadata indexes. Their files are stored in Google Drive under the configured payment-proofs folder or project MOM Pictures folders. Keep existing Drive files and access controls. Use a separate read-only legacy lookup for any verified historical records or links missing from Supabase. Verify the deployed DATABASE_SPREADSHEET_ID with the Apps Script owner before recording source absence as confirmed. If a module has no history and its owner confirms this, proceed with the unrelated modules without creating rows.

### Before production approval

The disposable employee `USR-0009` had their only Preview project grant removed and the access screen showed zero assignments. Confirm the employee deletion and removal of the exact `PV-RITA-ANKIT` disposable project and its isolated Drive folder before final sign-off. Preserve original employee and project records. No vendor invitation was sent. Vercel deployment protection blocked the employee sign-in attempt, so live employee attendance and timer writes were deferred. A restricted vendor invitation tests application authorization only after the invited browser can access the protected deployment. If that access cannot be established, record live Vendor Schedule as deferred and remove the fixture rather than relaxing protection. Retain the successful automated Attendance, Work in Hand, permission and Vendor Schedule evidence.

The operator reported that the isolated Preview synchronization converged with zero pending cell and typed changes or conflicts, 23,849 unchanged cell records, 59 unchanged typed records and 78 destination-only records retained. Keep the pre- and post-apply destination-only digest arrays with the release evidence. The reviewed PowerShell sequence compares the arrays and stops on any mismatch. A count alone cannot establish identity or contents. If the original pre-apply array is unavailable, record that evidence gap and retain the transactional preservation check. Do not rerun the import to recreate evidence.

Preserve the 198 historical records across 23 original project IDs with their original IDs and references. None mapped uniquely by project labels. Audit history accounts for 145; the other 53 are drawing, delivery and work records. Correct a reference separately only when backed by authoritative project evidence.

Live Admin validation opened Studio, Accounts, Projects, Tasks, Diary, Drive, Technical Table and Schedule/Spec Sheet. Team Availability displayed two available employees. Vercel logs confirmed the expected Payroll Machine Attendance 503 at SUPABASE_PAYROLL_BACKFILL_VERIFIED. An initial Home agenda error did not recur on the observed reload. Keep additional live attendance/WIH writes and vendor workflow tests on disposable Preview fixtures and retain existing Google Drive protections. Do not use current employee work records for fixture writes.

- Obtain a final export from the authoritative legacy workbook after freezing writes. Review StudioAttendance, StudioAttendanceCorrections, StudioLeaveRequests, VendorScheduleInvitations, VendorScheduleProducts and Payroll Machine Attendance. If an absent cutover tab is confirmed empty by its owner, list its exact title in SUPABASE_CONFIRMED_EMPTY_SOURCE_TABS, separated by a pipe. This records a confirmation without adding rows or changing the export. If payroll exists only in the machine export, reconcile it to existing employee IDs and use the existing machine import in isolated validation before moving it to production. Keep payroll and dependent summaries disabled until the approved source is reconciled.
- Confirm the approved target is through migration 021, back up the operational schema and retain the frozen workbook, the last-known-good deployment and legacy revision reference, and protected Drive references. Restore the archive once to a separate disposable database and compare row counts before cutover.
- In Preview, validate employee versus admin visibility in Team Availability, a timer paused by break and checkout, vendor invitation and review using test identities, and a sample payroll month against its authoritative report. Use isolated data only.

### Commands for the approved cutover

#### Production configuration checklist

Verify the Vercel project points to this repository, its Production Branch is `main`, and Vercel system variables are exposed. The gateway requires `VERCEL_ENV=production` and `VERCEL_GIT_COMMIT_REF=main`. Use the Git-integrated release deployment so the branch metadata comes from Vercel.

| Production setting | Required value or check |
| --- | --- |
| `SUPABASE_PRODUCTION_PROJECT_REF`, `SUPABASE_PRODUCTION_DATABASE_URL`, `SUPABASE_DB_CA` | Approved production ref, matching direct or session-pooler PostgreSQL URI for `/postgres` on port 5432, and trusted CA PEM. The URI must have no query parameters. |
| `SUPABASE_PRODUCTION_DRIVE_ROOT_ID` | Approved production Drive root, distinct from the Preview root. Match `PROJECTS_DRIVE_ROOT_FOLDER_ID` if set, otherwise `GOOGLE_DRIVE_FOLDER_ID`. |
| Optional Drive folder overrides | Leave `APP_FEEDBACK_FOLDER_ID`, `PORTAL_ARCHIVE_FOLDER_ID`, `DIARY_ATTACHMENTS_ROOT_FOLDER_ID`, `ACCOUNTS_TRANSACTION_ATTACHMENTS_FOLDER_ID` and `TECHNICAL_PRODUCT_ASSETS_FOLDER_ID` unset or set them to the approved root. |
| `GOOGLE_CLIENT_ID`, `ENLIGHTEN_PROXY_SECRET` | Preserve the production sign-in client and approved session secret. Confirm the production origin is authorized on the Google client. |
| Drive credentials | Preserve one approved credential set. The adapter prefers `GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON`, then the complete `GOOGLE_DRIVE_OAUTH_CLIENT_ID` / `GOOGLE_DRIVE_OAUTH_CLIENT_SECRET` / `GOOGLE_DRIVE_OAUTH_REFRESH_TOKEN` set, then the complete `GOOGLE_DRIVE_CLIENT_ID` / `GOOGLE_DRIVE_CLIENT_SECRET` / `GOOGLE_DRIVE_REFRESH_TOKEN` set. Verify access to the production root and historical files. |
| Core read gates | After approval and synchronization, set `SUPABASE_PRODUCTION_ROUTING`, `SUPABASE_PRODUCTION_OPERATIONAL_DATA_VERIFIED`, `SUPABASE_OPERATIONAL_ACCESS` and `SUPABASE_DIRECT_OPERATIONAL_READS` to `1` for the first release deployment. |
| Module data gates | Independently verify production backfills before setting `SUPABASE_LINEAR_BACKFILL_VERIFIED`, `SUPABASE_DIARY_BACKFILL_VERIFIED`, `SUPABASE_ACCOUNTS_BACKFILL_VERIFIED` and `SUPABASE_TECHNICAL_DOCUMENTATION_BACKFILL_VERIFIED` to `1`. |
| Write gates | Set `SUPABASE_DIRECT_OPERATIONAL_WRITES=0` for the first deployment. Leave `SUPABASE_ATTENDANCE_WRITES`, `SUPABASE_WIH_WRITES`, `SUPABASE_VENDOR_SCHEDULE_WRITES` and `SUPABASE_PAYROLL_BACKFILL_VERIFIED` unset. |
| Optional integrations | Preserve configured CAD, AI and WhatsApp settings if in use. Hold WhatsApp receipt delivery during the writer freeze. It requires the global write and Accounts data gates. Preserve `TECHNICAL_IMAGE_BRIDGE_URL` and `TECHNICAL_IMAGE_BRIDGE_SECRET` only if using private image exports. Keep mailbox scheduling disabled. |

Run the commands below only in the approved cutover window. Record the current Vercel production deployment URL and Git SHA. End active WIH timers, take the legacy workbook and background writers offline, and verify no production writer remains active. Take the final workbook export and database backup after the freeze. Keep the legacy deployment and the original Drive files available for recovery.

For a scoped initial release, leave SUPABASE_ATTENDANCE_WRITES, SUPABASE_WIH_WRITES, SUPABASE_VENDOR_SCHEDULE_WRITES and SUPABASE_PAYROLL_BACKFILL_VERIFIED unset. Each write guard requires an explicit value of 1 and the global write gate. Attendance break and checkout, and historical checkout corrections that can pause timers, require both Attendance and WIH flags. Close active timers before taking the writer offline. WIH and Dashboard reads use their non-mutating paths while WIH writes are disabled. Vendor invitation reads continue to enforce account and project access. Disabled writes return an error at the API and do not fall through to legacy routing.

Project and directory administration, floor zones, core drawing and Drive operations, Diary/MOM, Accounts excluding payroll and attendance summaries, and Technical data can use their existing Supabase write routes when their module prerequisites and permissions are satisfied. Any action expressly gated above stays disabled. Workspace projections maintained by other enabled project or drawing workflows are separate from the deferred employee timer and task actions. The live employee and vendor workflows remain deferred. Retain automated evidence separately.

For read-only Preview reconciliation, run the following from the release checkout with the established SUPABASE_PREVIEW_DATABASE_URL and SUPABASE_DB_CA already loaded in your private PowerShell session. The command verifies the exact Preview project and uses a read-only transaction. The optional baseline must be the workbook known to match the database before the new export. It allows source edits to Linear Application layout and captions only if the destination still matches that workbook.

```powershell
$env:SUPABASE_RECONCILIATION_BASELINE_FILE = (Resolve-Path ../../preview-source-2026-11-28.xlsx).Path
node scripts/production-data.mjs preview-plan ../../authoritative-operational-latest-2026-11-30.xlsx
```

On failure, use the JSON diagnostic on stderr. It reports the stage, safe code and affected database table when known. The diagnostic omits URLs, passwords, certificates and PostgreSQL error details. `SUPABASE_DB_CA` takes trusted PEM content. The preflight checks read-only status, schema usage, effective table access, RLS visibility and required columns. It does not run migrations.

For the approved Preview delta, use `preview-apply` with the review token from a fresh `preview-plan`. Review the `destinationOnly` entries by table first. The command is restricted to the isolated Preview ref, locks the operational tables, checks the review token again under lock, verifies that the destination-only record IDs and contents remain unchanged, and requires zero pending changes before commit. Run `preview-plan` again after commit. If commit status is ambiguous, run the read-only plan before retrying. Missing Preview source tabs remain visible in the plan. They do not authorize empty backfills or enabling Payroll summaries.

Run privately from this checkout. Load the approved database URL into SUPABASE_PRODUCTION_DATABASE_URL and set SUPABASE_PRODUCTION_PROJECT_REF, SUPABASE_PRODUCTION_DATA_TARGET (same ref) and SUPABASE_PRODUCTION_CA_FILE (trusted CA path). Use compatible pg_dump, pg_restore and psql on PATH. Keep the database password out of command arguments and logs.

```powershell
$archive = Read-Host 'Full path for a new protected backup archive'
node scripts/production-data.mjs backup $archive
if ($LASTEXITCODE -ne 0) { throw 'Backup failed' }
```

To rehearse restore in a separate authorized disposable database, load *that database's* URI, ref and CA in a separate private terminal using the same variable names. Set SUPABASE_RESTORE_SOURCE_PROJECT_REF to the source ref in the manifest and SUPABASE_RESTORE_DISPOSABLE_TARGET to the disposable ref. Verify the rehearsal target and stop its writers.

```powershell
$archive = Read-Host 'Full path to the protected backup archive'
$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $archive).Hash.ToLowerInvariant()
$env:SUPABASE_ROLLBACK_WRITERS_STOPPED = '1'
node scripts/production-data.mjs rehearse-restore $archive "--approve=$hash"
if ($LASTEXITCODE -ne 0) { throw 'Restore rehearsal failed' }
```

Once approved, freeze both operational writers, close active WIH timers and return to the production-target terminal. Review missingCutoverTabs, pendingLegacyAttendanceTransitions, conflicts, destination-only records, workbook checksum, preserved historical project relationships and journal totals before approving the delta.
Use a matching reviewed baseline for the production target if it has already been populated. The reconciliation approval token binds both workbook checksums and the target fingerprint.

```powershell
$workbook = Read-Host 'Full path to the frozen, reviewed workbook'
$env:SUPABASE_PRODUCTION_BACKUP_FILE = $archive
$env:SUPABASE_CUTOVER_WRITERS_FROZEN = '1'
node scripts/production-data.mjs plan $workbook
if ($LASTEXITCODE -ne 0) { throw 'Cutover plan failed' }
$review = Read-Host 'Paste the reviewed plan token after all gates pass'
node scripts/production-data.mjs apply $workbook "--approve=$review"
if ($LASTEXITCODE -ne 0) { throw 'Synchronization failed' }
node scripts/production-data.mjs plan $workbook
if ($LASTEXITCODE -ne 0) { throw 'Post-apply plan failed' }
```

Before apply, compare the plan checksum to the final export, review `destinationOnly` by table, and resolve conflicts, missing cutover tabs and pending legacy transitions. After apply, compare destination-only digests with the reviewed plan and require zero pending changes and conflicts. Preserve the 198 historical project references and reconcile journal totals against the final export.

After approval, configure the production read gates and merge the reviewed PR through GitHub. The Git integration deploys the approved `main` commit. Check the resulting deployment before enabling writes.

```powershell
vercel list --prod
$releaseDeployment = Read-Host 'Production deployment URL for the approved merge SHA'
vercel inspect $releaseDeployment --wait
if ($LASTEXITCODE -ne 0) { throw 'Production deployment verification failed' }
vercel logs --deployment $releaseDeployment --status-code '5xx' --since 10m
```

Confirm signed-out requests are rejected, Google Sign-In succeeds, project permissions hold, and critical reads return `x-enlighten-data-source: supabase-operational`. Then set `SUPABASE_DIRECT_OPERATIONAL_WRITES=1` for Production and redeploy the same reviewed `main` build from Vercel. Confirm its SHA, read-only behavior for the deferred workflows, and one authorized core write with readback. Resume only approved integrations after the new writer is confirmed active. Keep legacy writes stopped.

For rollback, freeze writers, preserve and reconcile all writes since cutover and redeploy the last-known-good application. Restore the archive only when approved and after verifying the original archive and production destination. Resume exactly one writer after verifying reconciled data.

```powershell
$knownGoodDeployment = Read-Host 'Recorded last-known-good production deployment URL'
vercel inspect $knownGoodDeployment
if ($LASTEXITCODE -ne 0) { throw 'Rollback target inspection failed' }
vercel rollback $knownGoodDeployment
if ($LASTEXITCODE -ne 0) { throw 'Application rollback failed' }
vercel rollback status
```

If the Vercel plan supports rollback only to the immediately preceding deployment, confirm that deployment is the recorded legacy build before initiating rollback. Keep a maintenance freeze if it is another Supabase build. Preserve post-cutover changes and obtain separate approval before executing the database restore below.

```powershell
$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $archive).Hash.ToLowerInvariant()
$env:SUPABASE_ROLLBACK_WRITERS_STOPPED = '1'
node scripts/production-data.mjs rollback $archive "--approve=$hash"
if ($LASTEXITCODE -ne 0) { throw 'Rollback restore failed' }
```

## Database setup

1. Confirm the Supabase project ref belongs to the disposable Preview project. The existing operational project ref is blocked by the API. Keep this connection separate from the production and existing operational credentials.
2. Apply every file under `supabase/migrations/` in filename order through `202611280021_vendor_schedule.sql` on a fresh Preview schema. On the existing 91-table Preview that has migrations 000–020, apply only the additive Vendor Schedule migration 021. It creates two RLS-enabled tables. If either previously empty vendor tab now contains records, reconcile those rows before cutover. Use the isolated Preview project's SQL editor or its PostgreSQL connection.
3. Run the workbook inventory and then the read-only synchronization. Use a private copy of the export. Review conflicts, totals, journal balances, and the existing 198 historical references to missing projects. Preserve those source rows and identifiers.
4. Populate only the approved isolated Preview project. An explicit apply requires the SHA-256 printed by the dry run. Repeat the dry run afterwards and confirm there are no new writes or unresolved conflicts. Preserve source IDs and keep the workbook out of Git.

```sh
node scripts/reconcile-operational-workbook.mjs /private/workbook.xlsx
node scripts/sync-operational-workbook.mjs /private/workbook.xlsx
node scripts/sync-operational-workbook.mjs /private/workbook.xlsx --apply=<dry-run-sha256>
node scripts/sync-operational-workbook.mjs /private/workbook.xlsx
```

The local migration command expects `SUPABASE_DATABASE_URL` and `SUPABASE_DB_CA` in the operator's shell. Verify the isolated connection before running it. Vercel uses the separate Preview-specific URL below. Machine attendance and other sources listed by the inventory require independent reconciliation if those features are exercised against historical data.

## Vercel settings

In the existing Vercel project, scope the following to **Preview** and the `supabase-consolidated` branch. Enable Vercel system environment variables so Git deployments provide `VERCEL_ENV` and `VERCEL_GIT_COMMIT_REF`.

| Variables | Preview values |
|---|---|
| `SUPABASE_PREVIEW_PROJECT_REF`, `SUPABASE_PREVIEW_DATABASE_URL`, `SUPABASE_DB_CA` | Isolated project ref, its PostgreSQL connection URL, and the trusted Supabase certificate. For a shared pooler URL, the username must end in the isolated project ref. |
| `SUPABASE_OPERATIONAL_ACCESS`, `SUPABASE_DIRECT_OPERATIONAL_READS` | `1` after the isolated database is ready. |
| `SUPABASE_DIRECT_OPERATIONAL_WRITES` | `1` only after confirming that the Preview contains the test dataset and only Preview Drive resources are writable. |
| `SUPABASE_LINEAR_BACKFILL_VERIFIED`, `SUPABASE_ACCOUNTS_BACKFILL_VERIFIED`, `SUPABASE_DIARY_BACKFILL_VERIFIED`, `SUPABASE_PAYROLL_BACKFILL_VERIFIED`, `SUPABASE_TECHNICAL_DOCUMENTATION_BACKFILL_VERIFIED` | Set each verified module to `1` after checking that module's isolated dataset. |
| `GOOGLE_CLIENT_ID`, `ENLIGHTEN_PROXY_SECRET` | Google Sign-In web client ID and a separate random secret of at least 32 characters. Authorize the exact Preview origin in the Google OAuth client. |
| `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN`, `GOOGLE_DRIVE_FOLDER_ID`, `SUPABASE_PREVIEW_DRIVE_ROOT_ID` | OAuth for a test account or mailbox with write access to the dedicated test root. Set both root IDs to the same dedicated folder. Leave legacy module-specific folder overrides unset. |
| `TECHNICAL_TEMPLATE_ID`, `TECHNICAL_DATABASE_URL` | Preview copies of the workbook template and technical document URL. Use workbook copies under the test root for linked Project Technical workbooks. |
| `TECHNICAL_IMAGE_BRIDGE_URL`, `TECHNICAL_IMAGE_BRIDGE_SECRET` | Standalone image bridge URL and a second, distinct random secret shared with that deployment. |

Enable Drive and Sheets APIs for the Drive OAuth client. For enabled integrations, use `MOM_MAIL_CLIENT_ID`, `MOM_MAIL_CLIENT_SECRET`, `MOM_MAIL_REFRESH_TOKEN` for MOM email, and `INTAKE_MAIL_CLIENT_ID`, `INTAKE_MAIL_CLIENT_SECRET`, `INTAKE_MAIL_REFRESH_TOKEN`, `EMAIL_INTAKE_ADDRESS` for drawing mail. Use test Gmail identities and fixture recipients. Configure the existing `APS_CLIENT_ID`, `APS_CLIENT_SECRET`, `APS_BUCKET` for CAD and the existing `OPENAI_API_KEY` for AI-assisted modules only if testing them. WhatsApp validation needs its existing Meta Graph settings, test phone and mapping, and a Preview `PUBLIC_APP_URL`.

Deploy from the branch as a Git Preview, then verify the project name, Git ref, commit SHA and deployment environment in Vercel before opening the URL. An authenticated `listProjects` call should return `X-Enlighten-Data-Source: supabase-operational`. The API fails closed when the branch, database, or Drive root fails the isolation check.

## Private Technical Sheet export

The application creates and styles the editable native sheet through Drive and Sheets APIs. PostgreSQL holds the export owner, job version, status and manifest. Only binary over-grid image insertion and checking image keys use the standalone Apps Script in `integrations/technical-image-bridge/Code.gs`.

1. Create a separate Apps Script project, paste the bridge file, and set Script Properties `TECHNICAL_IMAGE_BRIDGE_SECRET` and `TECHNICAL_IMAGE_BRIDGE_ROOT_ID`. The root must match the dedicated Preview Drive root.
2. Deploy it as a web app running as a Preview-only Drive identity. Allow HTTPS calls from the server. The bridge authenticates the HMAC and independently checks the folder ancestry before opening the workbook. Copy its `/exec` URL to the branch-scoped Vercel variable.
3. Export one fixture with a private PNG, merged cells, widths, row heights, styled headings, and literal formula-like text. Confirm the editable Google Sheet retains the original image dimensions and location after refresh. Repeating the same image batch should yield one image for each key. Verify that the private source image and exported workbook have their intended sharing settings.
4. Validate Schedule and native Technical reads with HTTPS `IMAGE()` cells and a workbook containing native in-cell images. The Sheets API reader currently resolves formula images. Native in-cell image parity remains a Preview validation item.
5. Google documents Excel-to-Sheets conversion but does not establish that conversion preserves the private images and exact editable layout used here. Online conversion was not verified. Use the bridge for image exports until an isolated conversion fixture proves parity.

## Functional validation

- Follow the Vendor Schedule SOP with two invited fixture accounts. Confirm the vendor sees only their assigned invitation, upload a private fixture PDF, submit an offer, request a revision, and approve the resubmission as project admin. Confirm that offers appear in Product Assessment only within the project, and that revoked or expired invitations fail.

- Sign in as a system admin, project admin, employee, viewer and contractor. Verify negative cases across projects, project roles and external vendor invitations.
- Create a disposable project, update zones, upload and classify a drawing, advance a WIH task, publish and withdraw a test drawing, and check audit records. Confirm the Drive mutations stay under the test root.
- Run Accounts reconciliation, invoice dependencies, Contra and permissions checks using fixtures. Validate attendance, payroll, MOM, Diary, meetings and session timing against the isolated records.
- Import Output into a dedicated workbook copy. Check Output backups, protected formula columns, CAL sequence and gaps, row separators, and Schedule and Spec output. Reopen the resulting workbook and edit a normal cell.
- Verify technical export ownership, private image dates and source sharing, image retries, and direct Google token refresh. Verify Gmail submission and follow-up against fixtures.
- Keep production traffic on its existing deployment. For Preview rollback, disable the read and write flags, or redeploy the last approved Preview commit. Keep the isolated database and workbook export for reconciliation.

## Drawing mailbox worker

The worker has no HTTP endpoint, cron registration, or automatic startup. Leave `EMAIL_INTAKE_POLL_ENABLED` unset during deployment. Test with mocked Gmail services first. Run a real one-shot Preview poll only after approval and only against the dedicated test mailbox, test senders, isolated database, and test Drive.

1. Scope `INTAKE_MAIL_CLIENT_ID`, `INTAKE_MAIL_CLIENT_SECRET`, and `INTAKE_MAIL_REFRESH_TOKEN` to the dedicated test mailbox. The Gmail token needs `gmail.readonly` and `gmail.send`. When the receiving address is a send-as alias, it also needs `gmail.settings.basic` to verify that alias. Set `EMAIL_INTAKE_PREVIEW_MAILBOX` to the OAuth Gmail profile address and `EMAIL_INTAKE_ADDRESS` to the receiving address. The latter must be a unique, active Team Master admin in Preview.
2. Set `EMAIL_ALLOWED_SENDERS` to the comma-separated fixture addresses registered as active, editable members. Set `EMAIL_INTAKE_START_MS` to the explicit Unix millisecond timestamp for the test window. Set `EMAIL_INTAKE_APP_URL` and `EMAIL_INTAKE_PREVIEW_ORIGIN` to the exact HTTPS Git Preview origin. Apply the `ENLIGHTEN_DRAWINGS` Gmail user label to the test threads.
3. In the isolated worker environment, set the same branch, database, and Drive isolation variables as Vercel. After approval, set `EMAIL_INTAKE_POLL_ENABLED=1` and run `node scripts/poll-drawing-mailbox.mjs --once`. If returned, resume a partially scanned page with `resumePageToken` or advance with `nextPageToken` by passing the token after `--once`. An empty resume token means repeat the first page. Unset the enable flag after the test.
4. Verify a supported attachment creates one sender-owned intake and one receipt across repeated runs. Confirm in the app, then check the correct project's Received folder and drawing register. Test rejected senders, inline images, oversized files, and a forged admin From header. For old admin-only rows, send a plain-text confirmation or cancellation from the receiving account so Gmail marks it SENT, and retain the ENL reference in the subject.
5. A Gmail send with an ambiguous outcome is held for reconciliation. Check the ledger's `pollerNotice.messageId` against Gmail Sent. The next run clears verified sends. Review any remaining attempt manually before clearing its `pollerSendAttemptAt` for a retry. Never reset the historical message IDs.

After Preview passes, before any separately approved production cutover, reconcile the latest legacy intake and message ledgers and the original mailbox start timestamp. Do not run both pollers against the same mailbox. Production credential scoping, scheduler activation, and stopping the old trigger require a separate release. This worker currently accepts only isolated Preview configuration.
