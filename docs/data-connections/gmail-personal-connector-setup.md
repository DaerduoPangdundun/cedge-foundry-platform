# Personal Gmail connector setup

The `gmail-personal` Source Type uses Google OAuth account consent. It never
accepts a Gmail password or enumerates other accounts. It supports full-mailbox
ingestion and governed mailbox writes, but every live write remains approval-
and process-gated.

## Google configuration

1. Create or select a Google Cloud project owned by the Gmail account.
2. Enable the Gmail API.
3. Configure the OAuth consent screen for an external/testing application and
   add the account as a test user when Google requires it.
4. Create an OAuth client of type **Desktop app**.
5. Keep the client id and client secret outside Git.

The authorization helper requests only `gmail.readonly` by default. Add
`--enable-drafts` for `gmail.compose`, or `--full-access` for
`https://mail.google.com/` plus `gmail.settings.basic`.

`https://mail.google.com/` is required only for irreversible deletion that
bypasses Trash. A public production application that stores restricted-scope
data can require Google verification and a security assessment. Personal Gmail
cannot use the Workspace-only `gmail.settings.sharing` domain delegation scope.

## Platform Source

Create a `gmail-personal` Data Connection Source with:

- `clientId`: the Google desktop OAuth client id;
- `userId`: `me`;
- `mailScope`: `approved_labels` or `all_mail`;
- `labelIds`: initially `INBOX`, required only for `approved_labels`;
- `includeSpamTrash`: explicit opt-in for Spam/Trash listing;
- optional bounded attachment download controls;
- optional `query`: for example `newer_than:30d` for a bounded snapshot only;
- an explicit evidence policy, retention policy, collection authority, and
  residency marker.

Then place the client values in the current process environment, or supply a
temporary Google desktop-client JSON through `--oauth-client-file`, and run:

```powershell
$env:GMAIL_OAUTH_CLIENT_ID = "..."
$env:GMAIL_OAUTH_CLIENT_SECRET = "..."
npm run demo:hk-school:gmail:authorize -- --project-id project-item-5d38fcb6 --source-id <configured-source-id>
```

For complete mailbox authorization, append `--full-access`. Arbitrary Gmail
queries cannot be preserved by the Gmail history API, so a Source configured
with `query` fails closed when an incremental checkpoint is supplied. Remove
the query before enabling incremental synchronization.

Open the printed authorization URL in the consenting account. The helper uses
PKCE and a loopback callback, then writes the client secret and refresh token
directly to the project-scoped platform secret store. It does not print the
refresh token or write it to disk.

## Runtime and governance

- Initial sync is a bounded snapshot and captures a Gmail `historyId` before
  listing messages so concurrent arrivals are recovered by the next run.
- Later runs use a user-and-mailbox-scope-bound `gmail-history-v1` checkpoint and emit
  update/delete change events. An expired history checkpoint fails closed and
  requires a reviewed snapshot.
- Text and HTML bodies are bounded. Attachment metadata is always retained;
  content download is opt-in and bounded per attachment and per message.
- Every ingested message receives an immutable SHA-256 communication-evidence
  envelope and exact Gmail API source URI.
- `writeBackRecords` is dry-run by default. Foundry persists the proposal,
  human decision, execution attempt, audit operation, and proposal-derived
  idempotency key before a live mutation is dispatched.
- Draft create/update requires `GMAIL_ENABLE_DRAFT_WRITEBACK=true`; send/reply
  requires `GMAIL_ENABLE_SEND_WRITEBACK=true`; label/read/archive/star/trash
  operations require `GMAIL_ENABLE_MAILBOX_MUTATION=true`.
- Permanent deletion requires `GMAIL_ENABLE_PERMANENT_DELETE=true`, an approval
  justification, and `confirmPermanentDelete=PERMANENTLY_DELETE:<messageId>`.
- Live validation should use only synthetic self-addressed messages. Do not
  mutate existing user mail during connector acceptance testing.
