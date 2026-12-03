# Enlighten client portal

Run `npm ci` and `npm run dev`, then open `/client` on the address Vite prints. The studio opens at `/`. Run `npm run build` to build both views.

The client dashboard uses the Studio project matrix. Meeting minutes, kickoff and mockup decisions appear below it. Drawings has 3Ds, Plans and the same Received/Sent table renderer used by Studio. Client downloads use published PDFs. The three Technical Table tabs reuse the Studio sheet renderers with the approved client-facing data. Final Schedule & Specification contains the issued schedule, specification and BOQ.

## Purchase orders and handover

The release button requires completed Product Assessment and issued Final Luminaire Schedule, Specification Sheet and Final BOQ records. Use sample billing details in the preview. Confirmation creates a printable purchase order, stores the sample order in this browser and offers an email draft. Choose **Preview vendor response** on a released order to enter lead time and accept both maintenance commitments. This local exercise does not send an email, invite a real vendor or incur a charge.

The ongoing sample hides As-built Drawings and Maintenance. Open `/client?preview=completed#maintenance` or use the separate completed-project preview to see the handover tabs. Open `/client?preview=site#site` to check optional Site Execution.

## Live integration

Pass only authorized project data into the client portal. Supply Studio register data in `project.drawingRegister` and client-visible Studio technical snapshots in `project.technicalSheets`. Keep source CAD, internal notes and other projects out of the client response. Use the project’s real status, separately granted `access.siteExecution` and configured `project.maintenance.minimumAmcFee`. The sample displays no assumed AMC amount.

With `preview={false}`, the client uses the injected `orderService.list(projectId)` and `orderService.release({projectId,itemId,boqRevision,billing})`. Before release, the service must authorize client membership, read the current issued BOQ and the signed-off assessment, confirm the final documents are issued, and reserve a single order for the project, item and BOQ revision. Return the authoritative order record with `number`, `projectName`, `boqRevision`, `item`, `billing`, `releasedAt` and optional `response`. Persist the order so the assigned client can download it and open a prefilled PO email. The client sends the email from their own account. Mount `VendorOrderResponse` for the authenticated vendor assigned to a released order. Persist the submitted lead time and both maintenance commitments in the same order record. Return them in subsequent list calls. The preview does not connect to that service.

## Architect CAD approval

`backend-patches/architect-cad-approval.patch` limits CAD metadata and downloads to explicitly approved Architect directory assignments. Apply and deploy it from the Apps Script backend root. The client Drawings view itself uses published PDFs.

## Client vendor workflow

Under Luminaire Schedule Design, the assigned client chooses the products, creates a vendor invitation link and opens an email draft addressed to the vendor. The draft copies the client and Enlighten. The client reviews and sends the email from their own email app. Under Product Assessment, the client reviews submitted options and selects one per fitting. The final BOQ allows a PO only when the client-selected vendor, model and unit quote match the issued item.

In the preview, the invitation and vendor response live in the same browser storage. Open **Preview vendor form** to try the vendor side. The form shows only invited products and has no client-selection controls. A local HTML file produces a sample email draft with a placeholder for a hosted invitation URL.

For live use, the host gives only the assigned client `access.canManageVendorWorkflow`. Inject `vendorService` with `list(projectId)` returning `{invitations,selections,decisions}`, `createInvitation({projectId,productIds,links,vendor,vendorEmail,clientEmail,studioEmail})` returning an invitation with its hosted `url`, `selectOption({projectId,productId,optionId})` returning current selections, and `saveRecommendation({projectId,productId,status,note})` returning current decisions. The service must enforce client membership on every read and mutation. The authenticated vendor submission route mounts `VendorSubmissionForm` with only that vendor's invitation and a service-backed callback. The PO release receives `offerId` and rechecks it against the current client selection and issued BOQ. This preview does not deploy those services.
