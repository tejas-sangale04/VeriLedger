# Company isolation rollout

## Before deployment

1. Stop new writes and drain pending Cloud Tasks on the old revision. Older jobs have no company ID. The new worker requires one and rejects those jobs.
2. Back up the shared Firestore collections and invoice objects. Verify the owners of historical data using trusted records. Leave records with uncertain ownership quarantined. Industry, display names and email domains are insufficient to assign ownership.
3. For an existing team, choose the owner's Firebase UID as the company ID. A trusted Firebase administrator can set the same company_id custom claim on verified team accounts while preserving their roles. Revoke refresh tokens after membership changes and have affected users sign in again. Never recycle Firebase UIDs. Use invitations for new accounts. Existing verified accounts keep their roles and require a trusted administrator for membership changes.
4. For each verified company, migrate related suppliers, products, purchase orders, receipts, invoices, audit log, rules, counters and ledger entries together under companies/{company_id}/{collection}/{document_id}. Preserve references and initialize counters above existing identifiers. Copy invoice files under companies/{UTF-8 company ID encoded as lowercase hex}/invoices/{sha256}.{extension} and update file_path. Check each order's creator belongs to its company. The application does not copy or delete legacy data automatically.
5. Keep the bucket private and client Firestore access denied. Wait for previously issued Cloud Storage links to expire. Deploy backend, worker and frontend together. Retire old revisions that can read shared collections. The updated invoice file API returns authenticated binary content.
6. Verify two accounts in the same industry cannot see or change each other's suppliers, orders, documents, approvals or totals. Verify shared team access with two roles in one company. Resume writes only after verifying the migrated records.

## Behaviour

New independent signups become administrators of their own company. Product editing, approvals and administrative operations still require the relevant role. The profile and industry are shared using the workspace owner UID. Only admins and the original workspace owner can edit company settings. Industry starter examples are common static data. Saved products are private to the company and filtered by industry. The PO buyer contact is the verified order creator. Before moving a user between companies, resolve any outstanding purchase orders that use that person's contact information.

## Inviting employees

1. Create a company and complete email verification. Sign in with the founder account.
2. Open Admin > User management. Enter the employee's work email, choose Staff or Manager, and select Send invitation. An invitation uses the existing OTP SMTP configuration. The limit is 25 invitation attempts per company per UTC day.
3. The recipient selects Sign up > Join a company and supplies the invitation code and the invited address. They complete email verification with a separate OTP. The server reads company and role from the invitation. A code is tied to one account and expires after 48 hours.
4. Revoke unused invitations from Pending invitations. To change the role before acceptance, revoke and invite again. Manage accepted employees through the role selector and Disable or Enable actions. Role changes require signing in again.

Verified accounts cannot transfer companies via signup. A company created before this release may have only a staff account. A trusted Firebase operator must confirm ownership and assign the admin role while preserving company_id before that company can invite its team.
