# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.11.0] - 2026-12-30

### Added

- Checkout takes the buyer's country, which the API now asks for with an account's first purchase: `country`, `company_name`, `tax_number` and `billing_period` on `CheckoutParams`. Outside the EU, Norway, Iceland and Liechtenstein, paid plans are sold only to businesses, so the business name and tax number are required there. The billing period can be set too.

## [0.10.0] - 2026-12-25

### Changed

- Breaking: `DomainAnalytics.open_rate` and `click_rate` can now be `null`. The API returns `null` when no delivered mail to that domain had open or click tracking, because 0% would say nobody opened it. This changes the field's type, so code that reads these fields needs updating.
- Breaking: `AnalyticsSummary` now has the names the API returns, such as `total_sent`, `total_delivered`, `delivery_rate_pct` and `open_rate_pct`. The older names (`sent`, `delivered`, `open_rate` and the rest) are optional, so code that reads them needs updating.
- `EmailEventType` gains `failed`, `rejected`, `opened_proxy` and the `cc_` and `bcc_` delivery events. An exhaustive `switch` over it needs the new cases.

### Added

- `DomainAnalytics.opens_tracked` and `clicks_tracked` show how many delivered emails each rate is out of. They are `null` when not known for every day in the period.
- `setAccountTracking(settings)` and `AccountTracking`: set the account's default open and click tracking. `Account` gains `open_tracking` and `click_tracking`.
- `updateSendingSubdomain(domainId, sendingSubdomain)` and `Domain.sending_subdomain`: change and read a domain's sending subdomain.
- `updateMailbox(id, skipSpamWebhooks)` and `AgentMailbox.skip_spam_webhooks`: choose whether a mailbox skips webhooks for spam.
- `InboundEmail` and `MailboxMessage` gain `sender_hostname`, `sender_hostname_status`, `sender_helo`, `sender_service`, `sender_country` and `sender_country_name`: what is known about the server that sent the message.

## [0.9.0] - 2026-12-12

### Added

- `@euromail/sdk/react`: the same client with React Email rendering. `react` on `SendEmailParams`, `BroadcastParams`, `CreateNewsletterParams`, `UpdateNewsletterParams`, `SendMailboxMessageParams`, `ReplyToMessageParams` and `ReplyToThreadParams` takes a React Email element. It is rendered once in your process into `html_body`, and a plain-text `text_body` is derived from that render unless one is set. Needs the optional peer dependency `@react-email/render` (`^1.2.0 || ^2.0.0`). The main entry never loads it.
- `react` that is not an element, or combined with `html_body` or a stored template, throws before any request. In `sendBatch` the error names the email's index. The client from `@euromail/sdk` refuses `react` and names the entry to import.
- `ReactEmailElement`: the structural type of the `react` field, so the SDK does not depend on `@types/react`.

## [0.8.0] - 2026-12-07

### Added

- `replyToThread(mailboxId, threadId, params)`: reply to a mailbox thread. It answers the newest message the mailbox received in the thread.
- `sendMailboxMessage(mailboxId, params)`: send a new message from a mailbox to `to` and optional `cc`, or continue one of its threads with `thread_id`.
- `idempotency_key` on `ReplyToMessageParams`, `ReplyToThreadParams` and `SendMailboxMessageParams`. Sending the same request again with the same key within 7 days sends nothing and returns the first send. A send with a key is retried on network errors, 429 and 5xx. Reusing the key for a different request throws `EuroMailError` with status 409, which is not retried.
- `OutboundMessage`: the result of all three sends.

### Changed

- `MailboxReplyResult` is now an alias of `OutboundMessage`, which adds `cc`, `thread_id`, `mailbox_message_id` and `recorded`.

## [0.7.0] - 2026-11-21

### Added

- `updateDomain(domainId, { require_tls })`: change a domain's settings. With `require_tls: true`, mail from the domain is never sent in plain text; a message to a server that offers no TLS fails instead. Only the fields given are sent. Needs the `domains:manage` scope.
- `Domain.require_tls`: whether the domain requires TLS for delivery.

## [0.6.0] - 2026-10-28

### Added

- `Domain.detected_provider`: the DNS host detected for the domain (for example `"cloudflare"`), or `null` until the first DNS check.

### Changed

- `options.idempotencyKey` is now sent as the body field `idempotency_key`, which is what the API dedupes on. The SDK no longer sends the `Idempotency-Key` header, which the API never read.
- A POST is retried only when its body carries an idempotency key. Sends with `params.idempotency_key` set now retry on 429, 5xx and network errors; before, they were sent once. `idempotencyKey` on other POST methods no longer turns on retries, and `sendBroadcast` is never retried.
- `sendBatch` gives each email without its own key a key derived from the batch key and the email's position, so a retried batch must keep the same emails in the same order.
- Passing an `options.idempotencyKey` that differs from `params.idempotency_key` throws before any request is made.

### Fixed

- The `User-Agent` header said `euromail-sdk-js/0.4.0` on every release since 0.4.0. It now names the installed version.

## [0.5.0] - 2026-09-04

### Added

- `verifyWebhookSignature()` (with `DEFAULT_TOLERANCE_SECONDS`) verifies a webhook delivery's `X-Euromail-Signature` header — `t=<unix_timestamp>,v1=<hex_hmac_sha256>` over the raw body, constant-time compared via `node:crypto`'s `timingSafeEqual`, 300s default tolerance, and support for a secret-rotation window carrying more than one `v1` entry.
- `importSuppressions()` / `exportSuppressions()`: bulk-import up to 10,000 addresses in one call (`POST /v1/suppressions/import`) and export the full suppression list as CSV (`GET /v1/suppressions/export`). New `ImportSuppressionsResult` type.

## [0.4.0] - 2026-07-07

### Added

- Agent mailbox methods bringing the SDK to full parity with the server API: `replyToMessage`, `listMailboxThreads`, `getMailboxThread`, `searchMailboxMessages`, `updateMessageLabels`, `getMessageAttachmentUrls`, `listMailboxContacts`, `getMailboxAnalytics`, and `updateAutoResponder`.
- Types: `ReplyToMessageParams`, `MailboxReplyResult`, `ListMailboxThreadsParams`, `GetMailboxThreadParams`, `SearchMailboxMessagesParams`, `MailboxAttachmentUrl`, `ListMailboxContactsParams`, `MailboxContact`, `MailboxAnalytics`, `UpdateAutoResponderParams`, `AutoResponderConfig`.
- `MailboxMessage`: added `in_reply_to`, `references_header`, `attachments_stored`, `attachments_metadata`, `classification`, `classification_confidence`, `classified_at`, `leased_until`, and `lease_token` to match the full server row.
- `AgentMailbox`: added `webhook_filters`, `auto_responder_enabled`, and `auto_responder_rules`.

## [0.3.0] - 2026-07-07

### Added

- `SendEmailParams`: `send_at` (schedule delivery), `tracking` (per-email open/click override), `transactional` (opt out of the default `List-Unsubscribe`-suppressing behavior for marketing/newsletter sends), and `stream` (route through a named message stream) — brings `sendEmail`/`sendBatch` up to date with the current `/v1/emails` API.
- `BroadcastParams`: `tracking` and `transactional` overrides for `sendBroadcast`.

## [0.2.0] - 2026-04-13

### Added

- Native agent mailbox support: `createMailbox`, `listMailboxes`, `getMailbox`, `deleteMailbox`, `listMessages`, `waitForNextMessage`, `deleteMessage`, `ackMessage`, `nackMessage`.
- Long-poll `waitForNextMessage` returns `null` on HTTP 408 timeout so callers can loop without try/catch.
- Types: `AgentMailbox`, `CreateAgentMailboxParams`, `ListAgentMailboxesParams`, `MailboxMessage`, `ListMailboxMessagesParams`, `WaitForNextMessageParams`, `LeasedMessage`.

## [0.1.2] - 2026-04-13

### Added

- `getEmailLinks` method to retrieve click statistics for tracked links in a sent email.
- `generateInsights` method to generate deliverability insight reports.
- `LinkClickStat`, `InsightSeverity`, `InsightArea`, `InsightFinding`, and `InsightReport` types.

## [0.1.1] - 2026-04-12

### Fixed

- Added CommonJS `require` export for compatibility with non-ESM projects.
- Updated repository URLs to point to the correct GitHub location.

## [0.1.0] - 2026-04-11

### Added

- Initial release of the `@euromail/sdk` TypeScript SDK.
- Full API coverage: emails, templates, domains, webhooks, suppressions, contact lists, newsletters, signup forms, analytics, audit logs, dead letters, inbound email, API keys, billing, GDPR, and email validation.
- Typed error classes: `EuroMailError`, `AuthenticationError`, `ValidationError`, `RateLimitError`.
- Automatic `EUROMAIL_API_URL` environment variable support for base URL.
- Configurable timeout with 30-second default.
