// ---- Request Types ----

export interface Attachment {
  filename: string;
  content: string;
  content_type: string;
}

/**
 * A React element, such as the result of `<WelcomeEmail name="Ada" />`.
 * Typed structurally so the SDK does not depend on `@types/react`; any JSX
 * element is assignable.
 */
export interface ReactEmailElement {
  type: unknown;
  props: unknown;
  key: unknown;
}

export interface SendEmailParams {
  from: string;
  /** Single recipient or array of recipients. */
  to: string | string[];
  /** Required unless `template_alias` is provided. */
  subject?: string;
  cc?: string[];
  bcc?: string[];
  reply_to?: string;
  html_body?: string;
  text_body?: string;
  /**
   * A React Email element, such as `<WelcomeEmail name="Ada" />`, rendered
   * in your process into `html_body` and a plain-text `text_body` (unless you
   * set one). Needs the client from `@euromail/sdk/react`. Cannot be combined
   * with `html_body` or `template_alias`.
   */
  react?: ReactEmailElement;
  template_alias?: string;
  template_data?: Record<string, unknown>;
  headers?: Record<string, string>;
  tags?: string[];
  metadata?: Record<string, string>;
  idempotency_key?: string;
  attachments?: Attachment[];
  /** Schedule delivery for a future RFC 3339 timestamp. */
  send_at?: string;
  /**
   * Per-email open/click tracking override. `false` disables tracking for
   * this email even if the account has tracking enabled; `true` enables it
   * even if the account default is off. Omit to use the account default.
   */
  tracking?: boolean;
  /**
   * Whether this is a transactional email (password reset, receipt,
   * notification). When `true` (the server default), `List-Unsubscribe`
   * headers are omitted so Gmail routes the message to Primary instead of
   * Promotions. Set to `false` for marketing/newsletter emails that need
   * one-click unsubscribe.
   */
  transactional?: boolean;
  /**
   * Message stream slug. Routes this email through the named stream,
   * enabling separate reputation tracking for transactional vs. marketing
   * email. Defaults to `"transactional"`; the stream must exist on the account.
   */
  stream?: string;
}

export interface SendBatchParams {
  emails: SendEmailParams[];
}

export interface CreateTemplateParams {
  alias: string;
  name: string;
  subject: string;
  html_body?: string;
  text_body?: string;
}

export interface UpdateTemplateParams {
  name?: string;
  subject?: string;
  html_body?: string;
  text_body?: string;
}

export interface CreateWebhookParams {
  url: string;
  events: WebhookEventType[];
}

export interface UpdateWebhookParams {
  url: string;
  events: WebhookEventType[];
  is_active: boolean;
}

export interface CreateContactListParams {
  name: string;
  description?: string;
  double_opt_in?: boolean;
}

export interface UpdateContactListParams {
  name: string;
  description?: string;
  double_opt_in: boolean;
}

export interface AddContactParams {
  email: string;
  metadata?: Record<string, string>;
}

export interface BulkAddContactsParams {
  contacts: { email: string; metadata?: Record<string, string> }[];
}

export interface ListContactsParams extends ListParams {
  status?: string;
}

export interface AnalyticsQuery {
  period?: "7d" | "30d" | "90d";
  from?: string;
  to?: string;
}

export interface TimeseriesQuery extends AnalyticsQuery {
  metrics?: string;
}

export interface DomainAnalyticsQuery extends AnalyticsQuery {
  limit?: number;
}

export interface ListParams {
  page?: number;
  per_page?: number;
}

export interface ListEmailsParams extends ListParams {
  status?: EmailStatus;
}

// ---- Response Types ----

export interface SendEmailResponse {
  id: string;
  message_id: string;
  status: EmailStatus;
  to: string;
  sandbox: boolean;
  scheduled_at: string | null;
  created_at: string;
}

export interface BatchError {
  index: number;
  error: string;
}

export interface SendBatchResponse {
  data: SendEmailResponse[];
  errors: BatchError[];
}

export type EmailStatus =
  | "queued"
  | "processing"
  | "sent"
  | "delivered"
  | "bounced"
  | "failed"
  | "rejected";

export interface Email {
  id: string;
  account_id: string;
  domain_id: string | null;
  message_id: string;
  from_address: string;
  to_address: string;
  cc: string[] | null;
  bcc: string[] | null;
  reply_to: string | null;
  subject: string;
  html_body: string | null;
  text_body: string | null;
  template_id: string | null;
  template_data: Record<string, unknown> | null;
  headers: Record<string, string>;
  tags: string[];
  metadata: Record<string, string>;
  status: EmailStatus;
  attempts: number;
  max_attempts: number;
  error_message: string | null;
  smtp_response: string | null;
  created_at: string;
  updated_at: string;
  sent_at: string | null;
}

export type EmailEventType =
  | "queued"
  | "processing"
  | "sent"
  | "delivered"
  | "bounced"
  | "deferred"
  | "failed"
  | "rejected"
  | "opened_proxy"
  | `${"cc" | "bcc"}_${"sent" | "deferred" | "bounced" | "failed" | "rejected"}`
  | "opened"
  | "clicked"
  | "complained"
  | "unsubscribed";

export interface EmailDetail {
  email: Email;
  events: EmailEvent[];
}

export interface EmailEvent {
  id: string;
  email_id: string;
  account_id: string;
  event_type: EmailEventType;
  bounce_type: string | null;
  bounce_category: string | null;
  remote_mta: string | null;
  diagnostic_code: string | null;
  user_agent: string | null;
  ip_address: string | null;
  link_url: string | null;
  raw_payload: Record<string, unknown> | null;
  created_at: string;
}

export interface Template {
  id: string;
  account_id: string;
  alias: string;
  name: string;
  subject: string;
  html_body: string | null;
  text_body: string | null;
  created_at: string;
  updated_at: string;
}

export interface Domain {
  sending_subdomain?: string | null;
  id: string;
  account_id: string;
  domain: string;
  dkim_selector: string;
  dkim_public_key: string;
  spf_verified: boolean;
  dkim_verified: boolean;
  dmarc_verified: boolean;
  return_path_verified: boolean;
  mx_verified: boolean;
  inbound_enabled: boolean;
  mx_verified_at: string | null;
  dns_records: Record<string, DnsRecord>;
  /** DNS host detected for the domain (e.g. `"cloudflare"`), or `null` before the first check. */
  detected_provider: string | null;
  /** When true, mail from this domain is never sent unencrypted; see {@link EuroMail.updateDomain}. */
  require_tls: boolean;
  verified_at: string | null;
  tracking_domain: string | null;
  tracking_domain_verified: boolean;
  tracking_domain_verified_at: string | null;
  created_at: string;
  updated_at: string;
}

/** Settings changeable through {@link EuroMail.updateDomain}. Omitted fields are left as they are. */
export interface UpdateDomainParams {
  /** Never send this domain's mail in plain text. A receiving server that offers no TLS gets no delivery. */
  require_tls?: boolean;
}

export interface DnsRecord {
  type: string;
  host: string;
  value: string;
  priority?: number;
}

export interface VerificationCheck {
  verified: boolean;
  detail: string;
}

export interface DomainVerificationResult {
  domain: Domain;
  checks: Record<string, VerificationCheck>;
}

/** @deprecated Use DomainVerificationResult instead */
export interface DomainVerification {
  domain: Domain;
  checks: Record<string, VerificationCheck>;
}

export type WebhookEventType =
  | "sent"
  | "delivered"
  | "bounced"
  | "opened"
  | "clicked"
  | "complained"
  | "email.inbound"
  | "account.auto_paused"
  | "insights.generated";

export interface Webhook {
  id: string;
  account_id: string;
  url: string;
  events: WebhookEventType[];
  is_active: boolean;
  /** Only present on POST /v1/webhooks (create). */
  secret?: string;
  /** Present on GET/list, absent on create. */
  failure_count?: number;
  last_success_at?: string | null;
  last_failure_at?: string | null;
  last_failure_reason?: string | null;
  created_at: string;
  updated_at: string;
}

export type SuppressionReason = "hard_bounce" | "complaint" | "fbl" | "manual" | "unsubscribe";

export interface Suppression {
  id: string;
  account_id: string;
  email_address: string;
  reason: SuppressionReason;
  source_email_id: string | null;
  created_at: string;
}

/** Result of a bulk suppression import (`POST /v1/suppressions/import`). */
export interface ImportSuppressionsResult {
  inserted: number;
  total_requested: number;
  invalid_addresses: string[];
}

export interface PaginatedResponse<T> {
  data: T[];
  pagination: {
    page: number;
    per_page: number;
    total: number;
    total_pages: number;
  };
}

export interface AccountTracking {
  open_tracking: boolean;
  click_tracking: boolean;
}

export interface Account extends Partial<AccountTracking> {
  id: string;
  name: string;
  email: string;
  plan: string;
  monthly_quota: number;
  emails_sent_this_month: number;
  quota_reset_at: string;
  created_at: string;
}

// ---- Sub-Account Types ----

export interface SubAccount {
  id: string;
  name: string;
  email: string;
  plan: string;
  monthly_quota: number;
  emails_sent_this_month: number;
  parent_account_id: string;
  is_active: boolean;
  created_at: string;
}

export interface CreateSubAccountParams {
  name: string;
  email: string;
  password: string;
  monthly_quota: number;
}

export interface UpdateSubAccountParams {
  name?: string;
  monthly_quota?: number;
  is_active?: boolean;
}

export interface ApiErrorResponse {
  status: number;
  code: string;
  message: string;
}

// ---- API Key Types ----

export interface ApiKey {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  is_active: boolean;
  last_used_at: string | null;
  created_at: string;
}

export interface ApiKeyCreated extends ApiKey {
  /** Full API key, only returned at creation. Store it securely. */
  key: string;
}

export interface CreateApiKeyParams {
  name: string;
  scopes?: string[];
}

// ---- Newsletter Types ----

export interface Newsletter {
  id: string;
  account_id: string;
  list_id: string | null;
  subject: string;
  from_address: string;
  html_body: string | null;
  text_body: string | null;
  template_id: string | null;
  template_data: Record<string, unknown> | null;
  reply_to: string | null;
  status: string;
  operation_id: string | null;
  scheduled_at: string | null;
  sent_at: string | null;
  total_recipients: number | null;
  created_at: string;
  updated_at: string;
}

export interface CreateNewsletterParams {
  list_id: string;
  subject: string;
  from_address: string;
  html_body?: string;
  text_body?: string;
  /**
   * A React Email element, such as `<WelcomeEmail name="Ada" />`, rendered
   * in your process into `html_body` and a plain-text `text_body` (unless you
   * set one). Needs the client from `@euromail/sdk/react`. Cannot be combined
   * with `html_body` or `template_id`.
   */
  react?: ReactEmailElement;
  template_id?: string;
  template_data?: Record<string, unknown>;
  reply_to?: string;
}

export interface UpdateNewsletterParams {
  list_id?: string;
  subject?: string;
  from_address?: string;
  html_body?: string;
  text_body?: string;
  /**
   * A React Email element, such as `<WelcomeEmail name="Ada" />`, rendered
   * in your process into `html_body` and a plain-text `text_body` (unless you
   * set one). Needs the client from `@euromail/sdk/react`. Cannot be combined
   * with `html_body` or `template_id`.
   */
  react?: ReactEmailElement;
  template_id?: string;
  template_data?: Record<string, unknown>;
  reply_to?: string;
}

export interface NewsletterSendResponse {
  operation_id: string;
  total_recipients: number;
  message: string;
}

// ---- Email Broadcast Types ----

export interface BroadcastParams {
  contact_list_id: string;
  from_address: string;
  subject?: string;
  html_body?: string;
  text_body?: string;
  /**
   * A React Email element, such as `<WelcomeEmail name="Ada" />`, rendered
   * in your process into `html_body` and a plain-text `text_body` (unless you
   * set one). Needs the client from `@euromail/sdk/react`. Cannot be combined
   * with `html_body` or `template_alias`.
   */
  react?: ReactEmailElement;
  template_alias?: string;
  template_data?: Record<string, unknown>;
  reply_to?: string;
  headers?: Record<string, string>;
  tags?: string[];
  send_at?: string;
  /** Per-broadcast open/click tracking override. Omit to use the account default. */
  tracking?: boolean;
  /**
   * Whether this is a transactional broadcast. Defaults to `false` server-side
   * because bulk sends are typically marketing email that needs
   * `List-Unsubscribe` headers for Gmail/Yahoo compliance. Set to `true` only
   * for operational bulk sends (e.g. account migration notices) where
   * unsubscribe headers are inappropriate.
   */
  transactional?: boolean;
}

export interface BroadcastResponse {
  operation_id: string;
  total_recipients: number;
  message: string;
}

// ---- Email Validation Types ----

export type Deliverable = "yes" | "no" | "unknown";

export interface EmailValidation {
  email: string;
  valid: boolean;
  deliverable: Deliverable;
  is_disposable: boolean;
  is_role: boolean;
  is_free: boolean;
  mx_found: boolean;
  reason: string | null;
}

// ---- Operation Types ----

export type OperationType = "broadcast" | "newsletter_send" | "bulk_import";
export type OperationStatus = "pending" | "processing" | "completed" | "failed";

export interface Operation {
  id: string;
  account_id: string;
  operation_type: OperationType;
  status: OperationStatus;
  total_items: number;
  completed_items: number;
  failed_items: number;
  error_summary: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  expires_at: string;
}

// ---- Billing Types ----

export interface BillingPlan {
  plan: string;
  monthly_quota: number;
  max_domains: number;
  max_templates: number;
  max_webhooks: number;
  max_contact_lists: number;
  max_sub_accounts: number;
  tracking_enabled: boolean;
  price_cents: number;
  stripe_price_id: string | null;
}

export interface Subscription {
  plan: string;
  subscription_status: string;
  stripe_subscription_id: string | null;
  billing_email: string;
  trial_ends_at: string | null;
  monthly_quota: number;
  emails_sent_this_month: number;
  limits: {
    max_domains: number;
    max_templates: number;
    max_webhooks: number;
    tracking_enabled: boolean;
    price_cents: number;
  };
}

export interface CheckoutParams {
  plan: string;
  success_url: string;
  cancel_url: string;
  /** Defaults to "monthly". */
  billing_period?: "monthly" | "annual";
  /** Two-letter code of the country where the buyer lives or the business is based. Required for the first purchase. */
  country?: string;
  /** Required, with `tax_number`, when `country` is outside the EU, Norway, Iceland and Liechtenstein, where only businesses can buy. */
  company_name?: string;
  tax_number?: string;
}

export interface CheckoutResponse {
  checkout_url: string;
}

export interface PortalParams {
  return_url: string;
}

export interface PortalResponse {
  portal_url: string;
}

// ---- GDPR Types ----

export interface GdprExport {
  email_address: string;
  emails: Record<string, unknown>[];
  events: Record<string, unknown>[];
  suppressions: Record<string, unknown>[];
  unsubscribe_events: Record<string, unknown>[];
  inbound_emails: Record<string, unknown>[];
}

export interface GdprExportResponse {
  data: GdprExport;
  exported_at: string;
}

export interface GdprEraseResponse {
  data: {
    email_address: string;
    rows_deleted: number;
    message: string;
  };
  operation_id: string;
}

// ---- Tracking Domain Types ----

export interface TrackingDomainResponse {
  data: Domain;
  cname_target: string;
}

export interface TrackingDomainVerification {
  data: Domain;
  tracking_check: {
    verified: boolean;
    detail: string;
  };
}

// ---- Contact List Types ----

export interface ContactList {
  id: string;
  account_id: string;
  name: string;
  description: string | null;
  double_opt_in: boolean;
  contact_count: number;
  created_at: string;
  updated_at: string;
}

export interface Contact {
  id: string;
  list_id: string;
  email: string;
  metadata: Record<string, string> | null;
  status: string;
  created_at: string;
}

export interface BulkAddContactsResponse {
  inserted: number;
  total_requested: number;
}

// ---- Analytics Types ----

export interface AnalyticsPeriod {
  from: string;
  to: string;
  period: string;
}

export interface AnalyticsSummary {
  data: {
    total_sent: number;
    total_delivered: number;
    total_bounced: number;
    total_failed: number;
    total_hard_bounces: number;
    total_soft_bounces: number;
    total_rejected: number;
    total_opens: number;
    total_unique_opens: number;
    total_clicks: number;
    total_unique_clicks: number;
    total_unsubscribes: number;
    total_proxy_opens: number;
    total_complaints: number;
    delivery_rate_pct: number | null;
    bounce_rate_pct: number | null;
    open_rate_pct: number | null;
    click_rate_pct: number | null;
    total_opens_tracked: number | null;
    total_clicks_tracked: number | null;
    complaint_rate_pct: number | null;
    unsubscribe_rate_pct: number | null;
    // Older API responses used shorter names.
    sent?: number;
    delivered?: number;
    bounced?: number;
    opens?: number;
    clicks?: number;
    complaints?: number;
    delivery_rate?: number;
    open_rate?: number;
    click_rate?: number;
  };
  period: AnalyticsPeriod;
}

export interface TimeseriesPoint {
  date: string;
  sent?: number;
  delivered?: number;
  bounced?: number;
  opens?: number;
  clicks?: number;
}

export interface TimeseriesResponse {
  data: TimeseriesPoint[];
  period: AnalyticsPeriod;
}

export interface DomainAnalytics {
  domain: string;
  sent: number;
  delivered: number;
  bounced: number;
  /** Delivered emails to this domain that carried an open pixel. `null` when not known for every day in the period. */
  opens_tracked: number | null;
  /** Delivered emails to this domain whose links were tracked. `null` when not known for every day in the period. */
  clicks_tracked: number | null;
  /** `null` when `opens_tracked` is zero or unknown. */
  open_rate: number | null;
  /** `null` when `clicks_tracked` is zero or unknown. */
  click_rate: number | null;
}

export interface DomainAnalyticsResponse {
  data: DomainAnalytics[];
  period: AnalyticsPeriod;
}

// ---- Webhook Types ----

export interface WebhookTestResponse {
  message: string;
  payload: Record<string, unknown>;
}

// ---- Dead Letter Types ----

export interface DeadLetter {
  id: string;
  email_id: string;
  account_id: string;
  from_address: string;
  to_address: string;
  subject: string;
  error_message: string;
  original_status: string;
  attempts: number;
  created_at: string;
}

export interface ListDeadLettersParams {
  count?: number;
}

// ---- Inbound Email Types ----

export interface InboundEmail {
  sender_country_name?: string | null;
  sender_country?: string | null;
  sender_helo?: string | null;
  sender_service?: string | null;
  sender_hostname_status?: string | null;
  sender_hostname?: string | null;
  id: string;
  account_id: string;
  domain_id: string;
  from_address: string;
  to_addresses: string[];
  subject: string;
  text_body: string | null;
  html_body: string | null;
  raw_size: number;
  created_at: string;
}

// ---- Inbound Route Types ----

export interface InboundRoute {
  id: string;
  account_id: string;
  domain_id: string;
  pattern: string;
  match_type: string;
  priority: number;
  webhook_url: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreateInboundRouteParams {
  domain_id: string;
  pattern: string;
  match_type: "exact" | "prefix" | "catch_all";
  priority?: number;
  webhook_url?: string;
}

export interface UpdateInboundRouteParams {
  pattern?: string;
  match_type?: "exact" | "prefix" | "catch_all";
  priority?: number;
  webhook_url?: string | null;
  is_active?: boolean;
}

// ---- Signup Form Types ----

export interface SignupForm {
  id: string;
  account_id: string;
  list_id: string;
  slug: string;
  title: string;
  description: string | null;
  success_message: string | null;
  redirect_url: string | null;
  custom_fields: CustomField[];
  theme: Record<string, unknown>;
  is_active: boolean;
  form_url: string;
  embed_code: string;
  created_at: string;
  updated_at: string;
}

export interface CustomField {
  name: string;
  label: string;
  type: string;
  required: boolean;
}

export interface CreateSignupFormParams {
  list_id: string;
  title: string;
  description?: string;
  success_message?: string;
  redirect_url?: string;
  custom_fields?: CustomField[];
  theme?: Record<string, unknown>;
}

export interface UpdateSignupFormParams {
  title: string;
  description?: string;
  success_message?: string;
  redirect_url?: string;
  custom_fields?: CustomField[];
  theme?: Record<string, unknown>;
}

// ---- Link Click Stats ----

/** Per-link click statistics for a single email. */
export interface LinkClickStat {
  url: string;
  clicks: number;
  /** Distinct calendar days on which the link was clicked. */
  unique_clicks: number;
  last_clicked_at: string;
}

// ---- Insights Types ----

export type InsightSeverity = "info" | "warn" | "critical";
export type InsightArea = "deliverability" | "reputation" | "performance" | "security";

export interface InsightFinding {
  severity: InsightSeverity;
  area: InsightArea;
  observation: string;
  recommendation: string;
}

/** An AI-generated operational insights report. */
export interface InsightReport {
  id: string;
  account_id: string | null;
  generated_at: string;
  period_start: string;
  period_end: string;
  model: string;
  input_tokens: number | null;
  output_tokens: number | null;
  summary: string;
  findings: InsightFinding[];
  raw_markdown: string | null;
  acknowledged_at: string | null;
}

// ---- Audit Log Types ----

export interface AuditLog {
  id: string;
  account_id: string;
  action: string;
  resource_type: string;
  resource_id: string | null;
  ip_address: string | null;
  user_agent: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
}

// ---- Agent Mailbox Types ----

export interface AgentMailbox {
  skip_spam_webhooks?: boolean;
  id: string;
  account_id: string;
  local_part: string;
  domain: string;
  address: string;
  display_name: string | null;
  /** Optional inbound webhook routing filters. Opaque JSON, nullable. */
  webhook_filters: unknown;
  auto_responder_enabled: boolean;
  /** Auto-responder rule set. Opaque JSON array, always present. */
  auto_responder_rules: unknown;
  created_at: string;
}

export interface CreateAgentMailboxParams {
  display_name?: string;
  local_part?: string;
  domain_id?: string;
}

export interface ListAgentMailboxesParams {
  limit?: number;
  offset?: number;
}

export interface MailboxMessage {
  sender_country_name?: string | null;
  sender_country?: string | null;
  sender_helo?: string | null;
  sender_service?: string | null;
  sender_hostname_status?: string | null;
  sender_hostname?: string | null;
  id: string;
  mailbox_id: string;
  account_id: string;
  message_id: string | null;
  mail_from: string;
  from_header: string | null;
  reply_to: string | null;
  subject: string | null;
  text_body: string | null;
  html_body: string | null;
  size_bytes: number;
  thread_id: string | null;
  in_reply_to: string | null;
  references_header: string | null;
  attachments_stored: boolean;
  /** Stored attachment metadata. Opaque JSON, nullable. */
  attachments_metadata: unknown;
  classification: string | null;
  classification_confidence: number | null;
  classified_at: string | null;
  labels: string[];
  read_at: string | null;
  leased_until: string | null;
  lease_token: string | null;
  created_at: string;
}

export interface ListMailboxMessagesParams {
  status?: "all" | "unread" | "read";
  limit?: number;
  offset?: number;
}

export interface WaitForNextMessageParams {
  timeout?: number;
}

export interface LeasedMessage {
  data: MailboxMessage;
  lease_token: string;
  lease_expires_at: string;
}

/**
 * Body of `replyToMessage`. Provide `text_body`, `html_body`, or both.
 *
 * `idempotency_key` (at most 255 bytes) makes the send safe to repeat: the
 * same reply with the same key from the same mailbox within 7 days sends
 * nothing, uses no quota, and returns the first send. "The same reply" is the
 * message id plus `text_body` and `html_body`. The same key with a different
 * request, or on another mailbox send route, is refused with 409. Keys are
 * scoped to the mailbox. An empty or whitespace-only key counts as no key.
 * This is a body field of the mailbox routes, separate from
 * `RequestOptions.idempotencyKey`, which applies only to `sendEmail` and
 * `sendBatch`.
 */
export interface ReplyToMessageParams {
  text_body?: string;
  html_body?: string;
  /**
   * A React Email element, such as `<WelcomeEmail name="Ada" />`, rendered
   * in your process into `html_body` and a plain-text `text_body` (unless you
   * set one). Needs the client from `@euromail/sdk/react`. Cannot be combined
   * with `html_body`.
   */
  react?: ReactEmailElement;
  idempotency_key?: string;
}

/**
 * Body of `replyToThread`. Provide `text_body`, `html_body`, or both.
 * `idempotency_key` works as on {@link ReplyToMessageParams}; here "the same
 * reply" is the thread id plus `text_body` and `html_body`.
 */
export interface ReplyToThreadParams {
  text_body?: string;
  html_body?: string;
  /**
   * A React Email element, such as `<WelcomeEmail name="Ada" />`, rendered
   * in your process into `html_body` and a plain-text `text_body` (unless you
   * set one). Needs the client from `@euromail/sdk/react`. Cannot be combined
   * with `html_body`.
   */
  react?: ReactEmailElement;
  idempotency_key?: string;
}

/**
 * Body of `sendMailboxMessage`. Provide `text_body`, `html_body`, or both.
 * `idempotency_key` works as on {@link ReplyToMessageParams}; here "the same
 * message" is `to`, `cc`, `subject`, `text_body`, `html_body` and `thread_id`.
 */
export interface SendMailboxMessageParams {
  /** Recipient, bare (`a@example.com`) or `Name <a@example.com>`. */
  to: string;
  /** Additional recipients. */
  cc?: string[];
  subject: string;
  text_body?: string;
  html_body?: string;
  /**
   * A React Email element, such as `<WelcomeEmail name="Ada" />`, rendered
   * in your process into `html_body` and a plain-text `text_body` (unless you
   * set one). Needs the client from `@euromail/sdk/react`. Cannot be combined
   * with `html_body`.
   */
  react?: ReactEmailElement;
  /** Continue an existing conversation of this mailbox. */
  thread_id?: string;
  idempotency_key?: string;
}

/** A message sent from an agent mailbox (reply, thread reply or new message). */
export interface OutboundMessage {
  /** The email's id, as used by `getEmail`. */
  id: string;
  status: string;
  message_id: string;
  to: string;
  cc: string[];
  subject: string;
  /** The mailbox conversation the message belongs to. */
  thread_id: string;
  /** The message as recorded in the mailbox thread, or `null` when it could not be recorded. */
  mailbox_message_id: string | null;
  /** Whether the message was recorded in the mailbox thread. */
  recorded: boolean;
}

/** Result of `replyToMessage`. Same shape as {@link OutboundMessage}. */
export type MailboxReplyResult = OutboundMessage;

export interface ListMailboxThreadsParams {
  limit?: number;
  offset?: number;
}

export interface GetMailboxThreadParams {
  limit?: number;
  offset?: number;
}

export interface SearchMailboxMessagesParams {
  limit?: number;
  offset?: number;
}

/**
 * A downloadable attachment on a mailbox message. When the attachment was
 * persisted to object storage, `url` is a pre-signed download link that
 * expires after `expires_in_seconds` (typically 1 hour). If the attachment
 * was never persisted, the server returns the raw stored metadata instead,
 * which may omit `url`/`expires_in_seconds` and carry other fields.
 */
export interface MailboxAttachmentUrl {
  filename: string;
  content_type: string;
  size: number;
  url?: string;
  expires_in_seconds?: number;
  [key: string]: unknown;
}

export interface ListMailboxContactsParams {
  limit?: number;
  offset?: number;
}

export interface MailboxContact {
  email: string;
  display_name: string | null;
  message_count: number;
  last_seen: string;
}

export interface MailboxAnalytics {
  total_messages: number;
  unread_messages: number;
  total_threads: number;
  messages_today: number;
  messages_this_week: number;
}

export interface UpdateAutoResponderParams {
  enabled?: boolean;
  rules?: unknown;
}

export interface AutoResponderConfig {
  auto_responder_enabled: boolean;
  auto_responder_rules: unknown;
}
