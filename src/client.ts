import { createHash } from "node:crypto";
import { EuroMailError } from "./errors.js";
import { type ReactRenderer, renderReact } from "./render-react.js";
import type {
  Account,
  AccountTracking,
  AddContactParams,
  AgentMailbox,
  AnalyticsQuery,
  AnalyticsSummary,
  ApiKey,
  ApiKeyCreated,
  AuditLog,
  AutoResponderConfig,
  BillingPlan,
  BroadcastParams,
  BroadcastResponse,
  BulkAddContactsParams,
  BulkAddContactsResponse,
  CheckoutParams,
  CheckoutResponse,
  Contact,
  ContactList,
  CreateAgentMailboxParams,
  CreateApiKeyParams,
  CreateContactListParams,
  CreateInboundRouteParams,
  CreateNewsletterParams,
  CreateSignupFormParams,
  CreateSubAccountParams,
  CreateTemplateParams,
  CreateWebhookParams,
  DeadLetter,
  Domain,
  DomainAnalyticsQuery,
  DomainAnalyticsResponse,
  DomainVerificationResult,
  Email,
  EmailDetail,
  EmailValidation,
  GdprEraseResponse,
  GdprExportResponse,
  GetMailboxThreadParams,
  ImportSuppressionsResult,
  InboundEmail,
  InboundRoute,
  InsightReport,
  LeasedMessage,
  LinkClickStat,
  ListAgentMailboxesParams,
  ListContactsParams,
  ListDeadLettersParams,
  ListEmailsParams,
  ListMailboxContactsParams,
  ListMailboxMessagesParams,
  ListMailboxThreadsParams,
  ListParams,
  MailboxAnalytics,
  MailboxAttachmentUrl,
  MailboxContact,
  MailboxMessage,
  MailboxReplyResult,
  Newsletter,
  NewsletterSendResponse,
  Operation,
  OutboundMessage,
  PaginatedResponse,
  PortalParams,
  PortalResponse,
  ReplyToMessageParams,
  ReplyToThreadParams,
  SearchMailboxMessagesParams,
  SendBatchParams,
  SendBatchResponse,
  SendEmailParams,
  SendEmailResponse,
  SendMailboxMessageParams,
  SignupForm,
  SubAccount,
  Subscription,
  Suppression,
  Template,
  TimeseriesQuery,
  TimeseriesResponse,
  TrackingDomainResponse,
  TrackingDomainVerification,
  UpdateAutoResponderParams,
  UpdateContactListParams,
  UpdateDomainParams,
  UpdateInboundRouteParams,
  UpdateNewsletterParams,
  UpdateSignupFormParams,
  UpdateSubAccountParams,
  UpdateTemplateParams,
  UpdateWebhookParams,
  WaitForNextMessageParams,
  Webhook,
  WebhookTestResponse,
} from "./types.js";
import { SDK_VERSION } from "./version.js";

export interface EuroMailConfig {
  apiKey?: string;
  baseUrl?: string;
  timeout?: number;
  /** Maximum automatic retries for network errors, 429, and 5xx responses. Default 2. */
  maxRetries?: number;
  /** Base delay (ms) for exponential backoff between retries. Default 200. */
  retryBaseDelayMs?: number;
}

export interface RequestOptions {
  /**
   * Idempotency key for `sendEmail` and `sendBatch`. The SDK writes it into the
   * request body as `idempotency_key` (the only place the API reads it), which
   * makes retries of that POST safe: the API returns the original email instead
   * of sending it again. For `sendBatch`, each email without its own
   * `idempotency_key` gets a key derived from this one and its position. Other
   * POST methods ignore this option. The agent mailbox sends (`replyToMessage`,
   * `replyToThread`, `sendMailboxMessage`) take their key as
   * `params.idempotency_key` instead, scoped to the mailbox.
   */
  idempotencyKey?: string;
  /** Abort signal for cancellation. Combined with the internal timeout. */
  signal?: AbortSignal;
}

const DEFAULT_BASE_URL = "https://api.euromail.dev";
const DEFAULT_TIMEOUT = 30_000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_RETRY_BASE_MS = 200;
const MAX_RETRY_DELAY_MS = 10_000;
const USER_AGENT = `euromail-sdk-js/${SDK_VERSION}`;
const RETRIABLE_STATUSES = new Set([429, 500, 502, 503, 504]);
const IDEMPOTENT_METHODS = new Set(["GET", "HEAD", "PUT", "DELETE", "OPTIONS"]);
/** Server-side limit for `idempotency_key` (crates/euromail-api, routes/emails.rs). */
const MAX_IDEMPOTENCY_KEY_LENGTH = 255;

/** Internal per-request options: `retrySafe` marks a POST whose body carries an idempotency key. */
type InternalRequestOptions = RequestOptions & { retrySafe?: boolean };

/**
 * Merge `options.idempotencyKey` into a send body. An explicit body value wins
 * when it matches; a different explicit value is a caller bug and throws.
 */
function withIdempotencyKey(
  params: SendEmailParams,
  optionKey: string | undefined,
): SendEmailParams {
  if (optionKey === undefined) return params;
  const bodyKey = params.idempotency_key;
  if (bodyKey !== undefined && bodyKey !== optionKey) {
    throw new Error(
      `euromail: options.idempotencyKey ("${optionKey}") conflicts with params.idempotency_key ("${bodyKey}")`,
    );
  }
  assertKeyLength(optionKey);
  return { ...params, idempotency_key: optionKey };
}

/**
 * Templates hold MiniJinja source. React escapes `>`, `&` and quotes in text,
 * which breaks template expressions, so a rendered component is not a safe
 * template body. Refused here for JavaScript callers the types do not stop.
 */
function refuseReactTemplate(params: object): void {
  if ("react" in params && (params as { react?: unknown }).react !== undefined) {
    throw new Error("euromail: templates do not accept `react`; pass `html_body` instead");
  }
}

/** The API measures keys in UTF-8 bytes, not UTF-16 code units. */
function assertKeyLength(key: string): void {
  if (Buffer.byteLength(key, "utf8") > MAX_IDEMPOTENCY_KEY_LENGTH) {
    throw new Error(
      `euromail: idempotency key must be ${MAX_IDEMPOTENCY_KEY_LENGTH} bytes or fewer (UTF-8)`,
    );
  }
}

/**
 * Per-email key for a batch. Hashed and namespaced so it cannot collide with
 * keys callers write themselves and always fits the length limit. Derived from
 * position, so a retried batch must keep the same order.
 */
function batchEmailKey(key: string, index: number): string {
  const digest = createHash("sha256")
    .update(JSON.stringify([key, index]))
    .digest("hex");
  return `euromail-batch-v1:${digest}`;
}

function resolveBaseUrl(explicit?: string): string {
  if (explicit) return explicit;
  if (typeof process !== "undefined" && process.env?.EUROMAIL_API_URL) {
    return process.env.EUROMAIL_API_URL;
  }
  return DEFAULT_BASE_URL;
}

export class EuroMail {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeout: number;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  /** Set by `@euromail/sdk/react`; without it, `react` params are refused. */
  protected reactRenderer: ReactRenderer | undefined;

  constructor(config: EuroMailConfig = {}) {
    const resolvedApiKey =
      config.apiKey ?? (typeof process !== "undefined" ? process.env?.EUROMAIL_API_KEY : undefined);

    if (!resolvedApiKey) {
      throw new Error(
        "EuroMail API key is required. Pass it as `apiKey` in the constructor config or set the EUROMAIL_API_KEY environment variable.",
      );
    }
    this.apiKey = resolvedApiKey;
    this.baseUrl = resolveBaseUrl(config.baseUrl).replace(/\/+$/, "");
    if (
      !this.baseUrl.startsWith("https://") &&
      !this.baseUrl.startsWith("http://localhost") &&
      !this.baseUrl.startsWith("http://127.0.0.1")
    ) {
      console.warn(
        "WARNING: EuroMail base URL does not use HTTPS. API keys will be sent in cleartext.",
      );
    }
    this.timeout = config.timeout ?? DEFAULT_TIMEOUT;
    this.maxRetries = Math.max(0, config.maxRetries ?? DEFAULT_MAX_RETRIES);
    this.retryBaseDelayMs = Math.max(0, config.retryBaseDelayMs ?? DEFAULT_RETRY_BASE_MS);
  }

  // ---- Account Methods ----

  async setAccountTracking(settings: AccountTracking): Promise<AccountTracking> {
    const { open_tracking, click_tracking } = settings;
    const result = await this.put<{ data: AccountTracking }>("/v1/account/tracking", {
      open_tracking,
      click_tracking,
    });
    return result.data;
  }

  /** Get the currently authenticated account (billing plan, quota, usage). */
  async getAccount(): Promise<Account> {
    const result = await this.get<{ data: Account }>("/v1/account");
    return result.data;
  }

  /** Export the account's data as a CSV string (GDPR data access). */
  async exportAccount(): Promise<string> {
    const response = await this.requestRaw("GET", "/v1/account/export");
    return response.text();
  }

  /**
   * Permanently delete the account and all associated data. Irreversible —
   * all emails, contacts, templates, and API keys are removed.
   */
  async deleteAccount(): Promise<void> {
    await this.delete("/v1/account");
  }

  // ---- Email Methods ----

  /**
   * Send a transactional email. Set `params.idempotency_key` (or
   * `options.idempotencyKey`, which the SDK copies into the body) to let the
   * SDK safely retry on transient failures (network errors, 429, 5xx); without
   * a key, the POST is sent once and not retried. Throws if both are set and
   * differ.
   */
  async sendEmail(params: SendEmailParams, options?: RequestOptions): Promise<SendEmailResponse> {
    const rendered = await renderReact(params, this.reactRenderer, ["template_alias"]);
    const body = withIdempotencyKey(rendered, options?.idempotencyKey);
    const result = await this.post<{ data: SendEmailResponse }>("/v1/emails", body, {
      ...options,
      retrySafe: body.idempotency_key !== undefined,
    });
    return result.data;
  }

  /**
   * Send a batch of emails in one request. The API deduplicates per email, so
   * `options.idempotencyKey` is turned into a derived per-email key (a hash of
   * the key and the email's position) on every email that has no
   * `idempotency_key` of its own. Retry a batch with the same emails in the
   * same order. The request is retried on transient failures only when every
   * email carries a key.
   */
  async sendBatch(params: SendBatchParams, options?: RequestOptions): Promise<SendBatchResponse> {
    const key = options?.idempotencyKey;
    if (key !== undefined) assertKeyLength(key);
    const rendered = await Promise.all(
      params.emails.map((email, index) =>
        renderReact(email, this.reactRenderer, ["template_alias"]).catch((cause: unknown) => {
          const reason = cause instanceof Error ? cause.message : String(cause);
          throw new Error(`euromail: emails[${index}]: ${reason}`, { cause });
        }),
      ),
    );
    const emails =
      key === undefined
        ? rendered
        : rendered.map((email, index) =>
            email.idempotency_key === undefined
              ? withIdempotencyKey(email, batchEmailKey(key, index))
              : email,
          );
    const body: SendBatchParams = { ...params, emails };
    return this.post<SendBatchResponse>("/v1/emails/batch", body, {
      ...options,
      retrySafe: emails.length > 0 && emails.every((e) => e.idempotency_key !== undefined),
    });
  }

  /**
   * Retrieve a single email with full metadata: events (sent, delivered,
   * opened, clicked, bounced), rendered body, and recipient info.
   */
  async getEmail(emailId: string): Promise<EmailDetail> {
    const result = await this.get<{ data: EmailDetail }>(
      `/v1/emails/${encodeURIComponent(emailId)}`,
    );
    return result.data;
  }

  /**
   * List emails, optionally filtered by status. Returns a single page; use
   * {@link paginateItems} to iterate across all pages automatically.
   */
  async listEmails(params?: ListEmailsParams): Promise<PaginatedResponse<Email>> {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.per_page) query.set("per_page", String(params.per_page));
    if (params?.status) query.set("status", params.status);
    return this.get<PaginatedResponse<Email>>(`/v1/emails?${query.toString()}`);
  }

  /**
   * Cancel a scheduled email before it is sent. No-op if the email has
   * already been dispatched.
   */
  async cancelScheduledEmail(emailId: string): Promise<SendEmailResponse> {
    const result = await this.post<{ data: SendEmailResponse }>(
      `/v1/emails/${encodeURIComponent(emailId)}/cancel`,
      {},
    );
    return result.data;
  }

  /** Per-link click statistics for an email (requires click tracking enabled). */
  async getEmailLinks(emailId: string): Promise<LinkClickStat[]> {
    const result = await this.get<{ data: LinkClickStat[] }>(
      `/v1/emails/${encodeURIComponent(emailId)}/links`,
    );
    return result.data;
  }

  /**
   * Send a broadcast (newsletter-style) to a contact list. The API has no
   * idempotency for broadcasts, so this POST is sent once and never retried.
   */
  async sendBroadcast(
    params: BroadcastParams,
    options?: RequestOptions,
  ): Promise<BroadcastResponse> {
    const result = await this.post<{ data: BroadcastResponse }>(
      "/v1/emails/broadcast",
      await renderReact(params, this.reactRenderer, ["template_alias"]),
      options,
    );
    return result.data;
  }

  // ---- Template Methods ----

  /** Create a reusable email template with optional variables. */
  async createTemplate(params: CreateTemplateParams): Promise<Template> {
    refuseReactTemplate(params);
    const result = await this.post<{ data: Template }>("/v1/templates", params);
    return result.data;
  }

  /** Get a template by id. */
  async getTemplate(templateId: string): Promise<Template> {
    const result = await this.get<{ data: Template }>(
      `/v1/templates/${encodeURIComponent(templateId)}`,
    );
    return result.data;
  }

  /** Update an existing template's subject, HTML, or variables. */
  async updateTemplate(templateId: string, params: UpdateTemplateParams): Promise<Template> {
    refuseReactTemplate(params);
    const result = await this.put<{ data: Template }>(
      `/v1/templates/${encodeURIComponent(templateId)}`,
      params,
    );
    return result.data;
  }

  /** Delete a template permanently. */
  async deleteTemplate(templateId: string): Promise<void> {
    await this.delete(`/v1/templates/${encodeURIComponent(templateId)}`);
  }

  /** List templates (paginated). Use {@link paginateItems} to auto-advance pages. */
  async listTemplates(params?: ListParams): Promise<PaginatedResponse<Template>> {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.per_page) query.set("per_page", String(params.per_page));
    return this.get<PaginatedResponse<Template>>(`/v1/templates?${query.toString()}`);
  }

  // ---- Domain Methods ----

  /**
   * Register a sending domain. The response contains DNS records (SPF, DKIM,
   * DMARC) that must be added to the domain's zone before {@link verifyDomain}
   * will succeed.
   */
  async addDomain(domain: string): Promise<Domain> {
    const result = await this.post<{ data: Domain }>("/v1/domains", { domain });
    return result.data;
  }

  async updateSendingSubdomain(domainId: string, sendingSubdomain: string): Promise<Domain> {
    const result = await this.put<{ data: Domain }>(
      `/v1/domains/${encodeURIComponent(domainId)}/sending-subdomain`,
      { sending_subdomain: sendingSubdomain },
    );
    return result.data;
  }

  /** Get a domain and its current verification state. */
  async getDomain(domainId: string): Promise<Domain> {
    const result = await this.get<{ data: Domain }>(`/v1/domains/${encodeURIComponent(domainId)}`);
    return result.data;
  }

  /**
   * Check DNS and mark the domain verified if SPF/DKIM/DMARC records are
   * correctly published. Safe to call repeatedly while waiting for DNS
   * propagation.
   */
  async verifyDomain(domainId: string): Promise<DomainVerificationResult> {
    const result = await this.post<{ data: DomainVerificationResult }>(
      `/v1/domains/${encodeURIComponent(domainId)}/verify`,
      {},
    );
    return result.data;
  }

  /**
   * Change a domain's settings; only the fields given are sent. With
   * `require_tls: true`, mail from this domain is never delivered in plain
   * text. Needs the `domains:manage` scope.
   */
  async updateDomain(domainId: string, params: UpdateDomainParams): Promise<Domain> {
    const result = await this.patch<{ data: Domain }>(
      `/v1/domains/${encodeURIComponent(domainId)}`,
      params,
    );
    return result.data;
  }

  /** Remove a sending domain. In-flight emails are not affected. */
  async deleteDomain(domainId: string): Promise<void> {
    await this.delete(`/v1/domains/${encodeURIComponent(domainId)}`);
  }

  /** List sending domains (paginated). */
  async listDomains(params?: ListParams): Promise<PaginatedResponse<Domain>> {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.per_page) query.set("per_page", String(params.per_page));
    return this.get<PaginatedResponse<Domain>>(`/v1/domains?${query.toString()}`);
  }

  async setTrackingDomain(
    domainId: string,
    trackingDomain: string,
  ): Promise<TrackingDomainResponse> {
    return this.put<TrackingDomainResponse>(
      `/v1/domains/${encodeURIComponent(domainId)}/tracking-domain`,
      { tracking_domain: trackingDomain },
    );
  }

  async verifyTrackingDomain(domainId: string): Promise<TrackingDomainVerification> {
    return this.post<TrackingDomainVerification>(
      `/v1/domains/${encodeURIComponent(domainId)}/verify-tracking`,
      {},
    );
  }

  async removeTrackingDomain(domainId: string): Promise<Domain> {
    const result = await this.request<{ data: Domain }>(
      "DELETE",
      `/v1/domains/${encodeURIComponent(domainId)}/tracking-domain`,
    );
    return result.data;
  }

  // ---- Webhook Methods ----

  /**
   * Subscribe a URL to webhook events (delivered, opened, clicked, bounced,
   * complained). The response includes a signing secret used to verify
   * inbound webhook requests.
   */
  async createWebhook(params: CreateWebhookParams): Promise<Webhook> {
    const result = await this.post<{ data: Webhook }>("/v1/webhooks", params);
    return result.data;
  }

  /** Get a webhook by id. */
  async getWebhook(webhookId: string): Promise<Webhook> {
    const result = await this.get<{ data: Webhook }>(
      `/v1/webhooks/${encodeURIComponent(webhookId)}`,
    );
    return result.data;
  }

  /** Update a webhook's URL or subscribed event types. */
  async updateWebhook(webhookId: string, params: UpdateWebhookParams): Promise<Webhook> {
    const result = await this.put<{ data: Webhook }>(
      `/v1/webhooks/${encodeURIComponent(webhookId)}`,
      params,
    );
    return result.data;
  }

  /** Send a synthetic event to the webhook URL to confirm it's reachable. */
  async testWebhook(webhookId: string): Promise<WebhookTestResponse> {
    const result = await this.post<{ data: WebhookTestResponse }>(
      `/v1/webhooks/${encodeURIComponent(webhookId)}/test`,
      {},
    );
    return result.data;
  }

  /** Unsubscribe a webhook. */
  async deleteWebhook(webhookId: string): Promise<void> {
    await this.delete(`/v1/webhooks/${encodeURIComponent(webhookId)}`);
  }

  /** List all webhooks (paginated). */
  async listWebhooks(params?: ListParams): Promise<PaginatedResponse<Webhook>> {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.per_page) query.set("per_page", String(params.per_page));
    return this.get<PaginatedResponse<Webhook>>(`/v1/webhooks?${query.toString()}`);
  }

  // ---- Suppression Methods ----

  /**
   * Add an address to the suppression list so future sends to it are blocked.
   * Reasons: `"hard_bounce"`, `"complaint"`, `"fbl"`, `"manual"` (default),
   * `"unsubscribe"`.
   */
  async addSuppression(email: string, reason?: string): Promise<Suppression> {
    const result = await this.post<{ data: Suppression }>("/v1/suppressions", {
      email_address: email,
      reason: reason ?? "manual",
    });
    return result.data;
  }

  /** Remove an address from the suppression list. Sends to it will resume. */
  async deleteSuppression(email: string): Promise<void> {
    await this.delete(`/v1/suppressions/${encodeURIComponent(email)}`);
  }

  /** List suppressed addresses (paginated). */
  async listSuppressions(params?: ListParams): Promise<PaginatedResponse<Suppression>> {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.per_page) query.set("per_page", String(params.per_page));
    return this.get<PaginatedResponse<Suppression>>(`/v1/suppressions?${query.toString()}`);
  }

  /** Bulk-import up to 10,000 addresses in one call. */
  async importSuppressions(emails: string[], reason?: string): Promise<ImportSuppressionsResult> {
    const result = await this.post<{ data: ImportSuppressionsResult }>(
      "/v1/suppressions/import",
      reason === undefined ? { emails } : { emails, reason },
    );
    return result.data;
  }

  /** Export the full suppression list as CSV. */
  async exportSuppressions(): Promise<string> {
    const response = await this.requestRaw("GET", "/v1/suppressions/export");
    return response.text();
  }

  // ---- Contact List Methods ----

  /** Create a new contact list for newsletters and broadcasts. */
  async createContactList(params: CreateContactListParams): Promise<ContactList> {
    const result = await this.post<{ data: ContactList }>("/v1/contact-lists", params);
    return result.data;
  }

  /** List all contact lists owned by the account. */
  async listContactLists(): Promise<ContactList[]> {
    const result = await this.get<{ data: ContactList[] }>("/v1/contact-lists");
    return result.data;
  }

  /** Get a contact list by id. */
  async getContactList(listId: string): Promise<ContactList> {
    const result = await this.get<{ data: ContactList }>(
      `/v1/contact-lists/${encodeURIComponent(listId)}`,
    );
    return result.data;
  }

  /** Update a contact list's name or custom fields. */
  async updateContactList(listId: string, params: UpdateContactListParams): Promise<ContactList> {
    const result = await this.put<{ data: ContactList }>(
      `/v1/contact-lists/${encodeURIComponent(listId)}`,
      params,
    );
    return result.data;
  }

  /** Delete a contact list and all its contacts. Irreversible. */
  async deleteContactList(listId: string): Promise<void> {
    await this.delete(`/v1/contact-lists/${encodeURIComponent(listId)}`);
  }

  /** Add a single contact to a list. For many contacts, prefer {@link bulkAddContacts}. */
  async addContact(listId: string, params: AddContactParams): Promise<Contact> {
    const result = await this.post<{ data: Contact }>(
      `/v1/contact-lists/${encodeURIComponent(listId)}/contacts`,
      params,
    );
    return result.data;
  }

  /**
   * Add many contacts to a list in one request. Returns per-contact status
   * (created vs. skipped/invalid) — partial success is expected.
   */
  async bulkAddContacts(
    listId: string,
    params: BulkAddContactsParams,
  ): Promise<BulkAddContactsResponse> {
    const result = await this.post<{ data: BulkAddContactsResponse }>(
      `/v1/contact-lists/${encodeURIComponent(listId)}/contacts`,
      params,
    );
    return result.data;
  }

  /** List contacts in a list (paginated), optionally filtered by status. */
  async listContacts(
    listId: string,
    params?: ListContactsParams,
  ): Promise<PaginatedResponse<Contact>> {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.per_page) query.set("per_page", String(params.per_page));
    if (params?.status) query.set("status", params.status);
    return this.get<PaginatedResponse<Contact>>(
      `/v1/contact-lists/${encodeURIComponent(listId)}/contacts?${query.toString()}`,
    );
  }

  /** Remove a contact from a list by email. */
  async removeContact(listId: string, email: string): Promise<void> {
    await this.delete(
      `/v1/contact-lists/${encodeURIComponent(listId)}/contacts/${encodeURIComponent(email)}`,
    );
  }

  // ---- Dead Letter Methods ----

  async listDeadLetters(params?: ListDeadLettersParams): Promise<DeadLetter[]> {
    const query = new URLSearchParams();
    if (params?.count) query.set("count", String(params.count));
    const result = await this.get<{ data: DeadLetter[] }>(`/v1/dead-letters?${query.toString()}`);
    return result.data;
  }

  async retryDeadLetter(id: string): Promise<void> {
    await this.post(`/v1/dead-letters/${encodeURIComponent(id)}/retry`, {});
  }

  async deleteDeadLetter(id: string): Promise<void> {
    await this.delete(`/v1/dead-letters/${encodeURIComponent(id)}`);
  }

  // ---- Inbound Email Methods ----

  async listInboundEmails(params?: ListParams): Promise<PaginatedResponse<InboundEmail>> {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.per_page) query.set("per_page", String(params.per_page));
    return this.get<PaginatedResponse<InboundEmail>>(`/v1/inbound?${query.toString()}`);
  }

  async getInboundEmail(id: string): Promise<InboundEmail> {
    const result = await this.get<{ data: InboundEmail }>(`/v1/inbound/${encodeURIComponent(id)}`);
    return result.data;
  }

  async deleteInboundEmail(id: string): Promise<void> {
    await this.delete(`/v1/inbound/${encodeURIComponent(id)}`);
  }

  // ---- Inbound Route Methods ----

  async createInboundRoute(params: CreateInboundRouteParams): Promise<InboundRoute> {
    const result = await this.post<{ data: InboundRoute }>("/v1/inbound-routes", params);
    return result.data;
  }

  async listInboundRoutes(params?: ListParams): Promise<PaginatedResponse<InboundRoute>> {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.per_page) query.set("per_page", String(params.per_page));
    return this.get<PaginatedResponse<InboundRoute>>(`/v1/inbound-routes?${query.toString()}`);
  }

  async getInboundRoute(id: string): Promise<InboundRoute> {
    const result = await this.get<{ data: InboundRoute }>(
      `/v1/inbound-routes/${encodeURIComponent(id)}`,
    );
    return result.data;
  }

  async updateInboundRoute(id: string, params: UpdateInboundRouteParams): Promise<InboundRoute> {
    const result = await this.put<{ data: InboundRoute }>(
      `/v1/inbound-routes/${encodeURIComponent(id)}`,
      params,
    );
    return result.data;
  }

  async deleteInboundRoute(id: string): Promise<void> {
    await this.delete(`/v1/inbound-routes/${encodeURIComponent(id)}`);
  }

  // ---- Sub-Account Methods ----

  async createSubAccount(params: CreateSubAccountParams): Promise<SubAccount> {
    const result = await this.post<{ data: SubAccount }>("/v1/accounts", params);
    return result.data;
  }

  async listSubAccounts(params?: ListParams): Promise<PaginatedResponse<SubAccount>> {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.per_page) query.set("per_page", String(params.per_page));
    return this.get<PaginatedResponse<SubAccount>>(`/v1/accounts?${query.toString()}`);
  }

  async getSubAccount(id: string): Promise<SubAccount> {
    const result = await this.get<{ data: SubAccount }>(`/v1/accounts/${encodeURIComponent(id)}`);
    return result.data;
  }

  async updateSubAccount(id: string, params: UpdateSubAccountParams): Promise<SubAccount> {
    const result = await this.patch<{ data: SubAccount }>(
      `/v1/accounts/${encodeURIComponent(id)}`,
      params,
    );
    return result.data;
  }

  async deleteSubAccount(id: string): Promise<void> {
    await this.delete(`/v1/accounts/${encodeURIComponent(id)}`);
  }

  async getSubAccountAnalytics(id: string, query?: AnalyticsQuery): Promise<AnalyticsSummary> {
    const params = this.buildAnalyticsQuery(query);
    return this.get<AnalyticsSummary>(
      `/v1/accounts/${encodeURIComponent(id)}/analytics?${params.toString()}`,
    );
  }

  async getAggregateAnalytics(query?: AnalyticsQuery): Promise<AnalyticsSummary> {
    const params = this.buildAnalyticsQuery(query);
    return this.get<AnalyticsSummary>(`/v1/analytics/aggregate?${params.toString()}`);
  }

  // ---- Analytics Methods ----

  async getAnalyticsOverview(query?: AnalyticsQuery): Promise<AnalyticsSummary> {
    const params = this.buildAnalyticsQuery(query);
    return this.get<AnalyticsSummary>(`/v1/analytics/overview?${params.toString()}`);
  }

  async getAnalyticsTimeseries(query?: TimeseriesQuery): Promise<TimeseriesResponse> {
    const params = this.buildAnalyticsQuery(query);
    if (query?.metrics) params.set("metrics", query.metrics);
    return this.get<TimeseriesResponse>(`/v1/analytics/timeseries?${params.toString()}`);
  }

  async getAnalyticsDomains(query?: DomainAnalyticsQuery): Promise<DomainAnalyticsResponse> {
    const params = this.buildAnalyticsQuery(query);
    if (query?.limit) params.set("limit", String(query.limit));
    return this.get<DomainAnalyticsResponse>(`/v1/analytics/domains?${params.toString()}`);
  }

  async exportAnalyticsCsv(query?: AnalyticsQuery): Promise<string> {
    const params = this.buildAnalyticsQuery(query);
    const response = await this.requestRaw("GET", `/v1/analytics/export?${params.toString()}`);
    return response.text();
  }

  // ---- Audit Log Methods ----

  async listAuditLogs(params?: ListParams): Promise<PaginatedResponse<AuditLog>> {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.per_page) query.set("per_page", String(params.per_page));
    return this.get<PaginatedResponse<AuditLog>>(`/v1/audit-logs?${query.toString()}`);
  }

  // ---- API Key Methods ----

  async createApiKey(params: CreateApiKeyParams): Promise<ApiKeyCreated> {
    const result = await this.post<{ data: ApiKeyCreated }>("/v1/api-keys", params);
    return result.data;
  }

  async listApiKeys(): Promise<ApiKey[]> {
    const result = await this.get<{ data: ApiKey[] }>("/v1/api-keys");
    return result.data;
  }

  async deleteApiKey(id: string): Promise<void> {
    await this.delete(`/v1/api-keys/${encodeURIComponent(id)}`);
  }

  async createSubAccountApiKey(
    subAccountId: string,
    params: CreateApiKeyParams,
  ): Promise<ApiKeyCreated> {
    const result = await this.post<{ data: ApiKeyCreated }>(
      `/v1/accounts/${encodeURIComponent(subAccountId)}/api-keys`,
      params,
    );
    return result.data;
  }

  // ---- Newsletter Methods ----

  async createNewsletter(params: CreateNewsletterParams): Promise<Newsletter> {
    const result = await this.post<{ data: Newsletter }>(
      "/v1/newsletters",
      await renderReact(params, this.reactRenderer, ["template_id"]),
    );
    return result.data;
  }

  async listNewsletters(params?: ListParams): Promise<Newsletter[]> {
    const query = new URLSearchParams();
    if (params?.page !== undefined || params?.per_page !== undefined) {
      const perPage = params.per_page ?? 20;
      const page = params.page ?? 1;
      query.set("limit", String(perPage));
      query.set("offset", String((page - 1) * perPage));
    }
    const qs = query.toString();
    const result = await this.get<{ data: Newsletter[] }>(`/v1/newsletters${qs ? `?${qs}` : ""}`);
    return result.data;
  }

  async getNewsletter(id: string): Promise<Newsletter> {
    const result = await this.get<{ data: Newsletter }>(
      `/v1/newsletters/${encodeURIComponent(id)}`,
    );
    return result.data;
  }

  async updateNewsletter(id: string, params: UpdateNewsletterParams): Promise<Newsletter> {
    const result = await this.put<{ data: Newsletter }>(
      `/v1/newsletters/${encodeURIComponent(id)}`,
      await renderReact(params, this.reactRenderer, ["template_id"]),
    );
    return result.data;
  }

  async deleteNewsletter(id: string): Promise<void> {
    await this.delete(`/v1/newsletters/${encodeURIComponent(id)}`);
  }

  async sendNewsletter(id: string): Promise<NewsletterSendResponse> {
    const result = await this.post<{ data: NewsletterSendResponse }>(
      `/v1/newsletters/${encodeURIComponent(id)}/send`,
      {},
    );
    return result.data;
  }

  // ---- Signup Form Methods ----

  async createSignupForm(params: CreateSignupFormParams): Promise<SignupForm> {
    const result = await this.post<{ data: SignupForm }>("/v1/signup-forms", params);
    return result.data;
  }

  async listSignupForms(): Promise<SignupForm[]> {
    const result = await this.get<{ data: SignupForm[] }>("/v1/signup-forms");
    return result.data;
  }

  async getSignupForm(id: string): Promise<SignupForm> {
    const result = await this.get<{ data: SignupForm }>(
      `/v1/signup-forms/${encodeURIComponent(id)}`,
    );
    return result.data;
  }

  async updateSignupForm(id: string, params: UpdateSignupFormParams): Promise<SignupForm> {
    const result = await this.put<{ data: SignupForm }>(
      `/v1/signup-forms/${encodeURIComponent(id)}`,
      params,
    );
    return result.data;
  }

  async deleteSignupForm(id: string): Promise<void> {
    await this.delete(`/v1/signup-forms/${encodeURIComponent(id)}`);
  }

  async toggleSignupForm(id: string): Promise<SignupForm> {
    const result = await this.post<{ data: SignupForm }>(
      `/v1/signup-forms/${encodeURIComponent(id)}/toggle`,
      {},
    );
    return result.data;
  }

  // ---- Email Validation Methods ----

  /**
   * Check whether an address has valid syntax, a real MX record, and is not
   * on known disposable or role-based block lists. Useful for cleaning
   * contact lists before a broadcast.
   */
  async validateEmail(email: string): Promise<EmailValidation> {
    return this.post<EmailValidation>("/v1/validate", { email });
  }

  // ---- Operation Methods ----

  async listOperations(params?: ListParams): Promise<PaginatedResponse<Operation>> {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.per_page) query.set("per_page", String(params.per_page));
    return this.get<PaginatedResponse<Operation>>(`/v1/operations?${query.toString()}`);
  }

  async getOperation(id: string): Promise<Operation> {
    const result = await this.get<{ data: Operation }>(`/v1/operations/${encodeURIComponent(id)}`);
    return result.data;
  }

  // ---- Billing Methods ----

  async listPlans(): Promise<BillingPlan[]> {
    const result = await this.get<{ data: BillingPlan[] }>("/v1/billing/plans");
    return result.data;
  }

  async getSubscription(): Promise<Subscription> {
    const result = await this.get<{ data: Subscription }>("/v1/billing/subscription");
    return result.data;
  }

  async createCheckout(params: CheckoutParams): Promise<CheckoutResponse> {
    const result = await this.post<{ data: CheckoutResponse }>("/v1/billing/checkout", params);
    return result.data;
  }

  async createBillingPortal(params: PortalParams): Promise<PortalResponse> {
    const result = await this.post<{ data: PortalResponse }>("/v1/billing/portal", params);
    return result.data;
  }

  // ---- Insights Methods ----

  async generateInsights(): Promise<InsightReport> {
    return this.post<InsightReport>("/v1/insights/generate", {});
  }

  // ---- GDPR Methods ----

  async gdprExport(email: string): Promise<GdprExportResponse> {
    return this.get<GdprExportResponse>(`/v1/gdpr/export?email=${encodeURIComponent(email)}`);
  }

  async gdprErase(email: string): Promise<GdprEraseResponse> {
    return this.request<GdprEraseResponse>(
      "DELETE",
      `/v1/gdpr/erase?email=${encodeURIComponent(email)}`,
    );
  }

  // ---- Agent Mailbox Methods ----

  /**
   * Create an inbound mailbox for an AI agent. Messages arrive via the
   * server's queue and are consumed with {@link waitForNextMessage} +
   * {@link ackMessage} / {@link nackMessage}.
   */
  async createMailbox(params?: CreateAgentMailboxParams): Promise<AgentMailbox> {
    const result = await this.post<{ data: AgentMailbox }>("/v1/agent-mailboxes", params ?? {});
    return result.data;
  }

  /** List all agent mailboxes. Uses limit/offset pagination. */
  async listMailboxes(params?: ListAgentMailboxesParams): Promise<AgentMailbox[]> {
    const query = new URLSearchParams();
    if (params?.limit !== undefined) query.set("limit", String(params.limit));
    if (params?.offset !== undefined) query.set("offset", String(params.offset));
    const qs = query.toString();
    const result = await this.get<{ data: AgentMailbox[] }>(
      `/v1/agent-mailboxes${qs ? `?${qs}` : ""}`,
    );
    return result.data;
  }

  async updateMailbox(id: string, skipSpamWebhooks: boolean): Promise<AgentMailbox> {
    const result = await this.patch<{ data: AgentMailbox }>(
      `/v1/agent-mailboxes/${encodeURIComponent(id)}`,
      { skip_spam_webhooks: skipSpamWebhooks },
    );
    return result.data;
  }

  async getMailbox(id: string): Promise<AgentMailbox> {
    const result = await this.get<{ data: AgentMailbox }>(
      `/v1/agent-mailboxes/${encodeURIComponent(id)}`,
    );
    return result.data;
  }

  async deleteMailbox(id: string): Promise<void> {
    await this.delete(`/v1/agent-mailboxes/${encodeURIComponent(id)}`);
  }

  async listMessages(
    mailboxId: string,
    params?: ListMailboxMessagesParams,
  ): Promise<MailboxMessage[]> {
    const query = new URLSearchParams();
    if (params?.status) query.set("status", params.status);
    if (params?.limit !== undefined) query.set("limit", String(params.limit));
    if (params?.offset !== undefined) query.set("offset", String(params.offset));
    const qs = query.toString();
    const result = await this.get<{ data: MailboxMessage[] }>(
      `/v1/agent-mailboxes/${encodeURIComponent(mailboxId)}/messages${qs ? `?${qs}` : ""}`,
    );
    return result.data;
  }

  /**
   * Long-poll for the next message in a mailbox. Acquires a lease that must be
   * released via `ackMessage` (success) or `nackMessage` (retry). Returns
   * `null` when the server responds with HTTP 408 (no message arrived within
   * the timeout window).
   */
  async waitForNextMessage(
    mailboxId: string,
    params?: WaitForNextMessageParams,
  ): Promise<LeasedMessage | null> {
    const query = new URLSearchParams();
    if (params?.timeout !== undefined) query.set("timeout", String(params.timeout));
    const qs = query.toString();
    const path = `/v1/agent-mailboxes/${encodeURIComponent(mailboxId)}/messages/next${qs ? `?${qs}` : ""}`;

    // Dedicated code path: the long-poll endpoint returns HTTP 408 with no body
    // when no message arrives. We treat that as a non-error `null` result so
    // callers can simply re-invoke in a loop without catching.
    const url = `${this.baseUrl}${path}`;
    const controller = new AbortController();
    // Give the network a little slack on top of the server-side long-poll
    // timeout so the request isn't aborted right before the server responds.
    const serverTimeoutMs = (params?.timeout ?? 30) * 1000;
    const clientTimeoutMs = Math.max(this.timeout, serverTimeoutMs + 5_000);
    const timer = setTimeout(() => controller.abort(), clientTimeoutMs);

    try {
      const response = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          Accept: "application/json",
          "User-Agent": USER_AGENT,
        },
        signal: controller.signal,
      });

      if (response.status === 408) {
        return null;
      }

      if (!response.ok) {
        throw await EuroMailError.fromResponse(response);
      }

      return (await response.json()) as LeasedMessage;
    } finally {
      clearTimeout(timer);
    }
  }

  async deleteMessage(mailboxId: string, messageId: string): Promise<void> {
    await this.delete(
      `/v1/agent-mailboxes/${encodeURIComponent(mailboxId)}/messages/${encodeURIComponent(messageId)}`,
    );
  }

  /**
   * Acknowledge a leased message as successfully processed. Releases the
   * lease and marks the message as handled.
   */
  async ackMessage(mailboxId: string, messageId: string, leaseToken: string): Promise<void> {
    await this.post(
      `/v1/agent-mailboxes/${encodeURIComponent(mailboxId)}/messages/${encodeURIComponent(messageId)}/ack`,
      { lease_token: leaseToken },
    );
  }

  /**
   * Negative-acknowledge a leased message. Releases the lease and returns
   * the message to the queue for another consumer to process.
   */
  async nackMessage(mailboxId: string, messageId: string, leaseToken: string): Promise<void> {
    await this.post(
      `/v1/agent-mailboxes/${encodeURIComponent(mailboxId)}/messages/${encodeURIComponent(messageId)}/nack`,
      { lease_token: leaseToken },
    );
  }

  /**
   * Send a reply to a mailbox message. The reply threads onto the original via
   * `In-Reply-To`/`References`. Provide `text_body`, `html_body`, or both.
   *
   * Set `params.idempotency_key` to make the send safe to repeat: the API
   * returns the first send instead of sending again, and the SDK retries the
   * POST on network errors, 429 and 5xx. A 409 (the key was used for a
   * different request) is thrown as `EuroMailError` and never retried. This
   * body key is separate from `RequestOptions.idempotencyKey`, which only
   * `sendEmail` and `sendBatch` read.
   */
  async replyToMessage(
    mailboxId: string,
    messageId: string,
    params: ReplyToMessageParams,
  ): Promise<MailboxReplyResult> {
    return this.sendFromMailbox(
      `/v1/agent-mailboxes/${encodeURIComponent(mailboxId)}/messages/${encodeURIComponent(messageId)}/reply`,
      params,
    );
  }

  /**
   * Reply to a mailbox thread: answers the newest message the mailbox received
   * in it, so no message id is needed. Provide `text_body`, `html_body`, or
   * both. `params.idempotency_key` works as on {@link replyToMessage}.
   */
  async replyToThread(
    mailboxId: string,
    threadId: string,
    params: ReplyToThreadParams,
  ): Promise<OutboundMessage> {
    return this.sendFromMailbox(
      `/v1/agent-mailboxes/${encodeURIComponent(mailboxId)}/threads/${encodeURIComponent(threadId)}/reply`,
      params,
    );
  }

  /**
   * Send a new message from a mailbox. Pass `thread_id` to continue one of the
   * mailbox's conversations. Provide `text_body`, `html_body`, or both.
   * `params.idempotency_key` works as on {@link replyToMessage}.
   */
  async sendMailboxMessage(
    mailboxId: string,
    params: SendMailboxMessageParams,
  ): Promise<OutboundMessage> {
    return this.sendFromMailbox(
      `/v1/agent-mailboxes/${encodeURIComponent(mailboxId)}/messages`,
      params,
    );
  }

  /**
   * POST a mailbox send. The body goes out as given, so a missing
   * `idempotency_key` stays absent. Retried only when the body carries a key
   * the API counts (empty and whitespace-only keys count as none).
   */
  private async sendFromMailbox(
    path: string,
    params: ReplyToMessageParams | ReplyToThreadParams | SendMailboxMessageParams,
  ): Promise<OutboundMessage> {
    const key = params.idempotency_key;
    const body = await renderReact(params, this.reactRenderer);
    const result = await this.post<{ data: OutboundMessage }>(path, body, {
      retrySafe: key !== undefined && key.trim() !== "",
    });
    return result.data;
  }

  /**
   * List conversation threads in a mailbox. Each row is the latest message of
   * a thread. Uses limit/offset pagination.
   */
  async listMailboxThreads(
    mailboxId: string,
    params?: ListMailboxThreadsParams,
  ): Promise<MailboxMessage[]> {
    const query = new URLSearchParams();
    if (params?.limit !== undefined) query.set("limit", String(params.limit));
    if (params?.offset !== undefined) query.set("offset", String(params.offset));
    const qs = query.toString();
    const result = await this.get<{ data: MailboxMessage[] }>(
      `/v1/agent-mailboxes/${encodeURIComponent(mailboxId)}/threads${qs ? `?${qs}` : ""}`,
    );
    return result.data;
  }

  /**
   * Fetch every message in a single thread, in chronological (ascending)
   * order. Uses limit/offset pagination.
   */
  async getMailboxThread(
    mailboxId: string,
    threadId: string,
    params?: GetMailboxThreadParams,
  ): Promise<MailboxMessage[]> {
    const query = new URLSearchParams();
    if (params?.limit !== undefined) query.set("limit", String(params.limit));
    if (params?.offset !== undefined) query.set("offset", String(params.offset));
    const qs = query.toString();
    const result = await this.get<{ data: MailboxMessage[] }>(
      `/v1/agent-mailboxes/${encodeURIComponent(mailboxId)}/threads/${encodeURIComponent(threadId)}${qs ? `?${qs}` : ""}`,
    );
    return result.data;
  }

  /** Full-text search messages in a mailbox. `query` must be 1–500 chars. */
  async searchMailboxMessages(
    mailboxId: string,
    query: string,
    params?: SearchMailboxMessagesParams,
  ): Promise<MailboxMessage[]> {
    const search = new URLSearchParams();
    search.set("q", query);
    if (params?.limit !== undefined) search.set("limit", String(params.limit));
    if (params?.offset !== undefined) search.set("offset", String(params.offset));
    const result = await this.get<{ data: MailboxMessage[] }>(
      `/v1/agent-mailboxes/${encodeURIComponent(mailboxId)}/messages/search?${search.toString()}`,
    );
    return result.data;
  }

  /**
   * Replace the labels on a message (full replace, not a merge). Returns the
   * resulting label set.
   */
  async updateMessageLabels(
    mailboxId: string,
    messageId: string,
    labels: string[],
  ): Promise<string[]> {
    const result = await this.put<{ data: { labels: string[] } }>(
      `/v1/agent-mailboxes/${encodeURIComponent(mailboxId)}/messages/${encodeURIComponent(messageId)}/labels`,
      { labels },
    );
    return result.data.labels;
  }

  /**
   * Get download URLs for a message's attachments. Each URL is pre-signed and
   * expires after `expires_in_seconds`. If the attachments were never
   * persisted to object storage, the raw stored metadata is returned instead
   * and `url`/`expires_in_seconds` may be absent.
   */
  async getMessageAttachmentUrls(
    mailboxId: string,
    messageId: string,
  ): Promise<MailboxAttachmentUrl[]> {
    const result = await this.get<{ data: MailboxAttachmentUrl[] }>(
      `/v1/agent-mailboxes/${encodeURIComponent(mailboxId)}/messages/${encodeURIComponent(messageId)}/attachments`,
    );
    return result.data;
  }

  /** List distinct correspondents seen in a mailbox. Uses limit/offset pagination. */
  async listMailboxContacts(
    mailboxId: string,
    params?: ListMailboxContactsParams,
  ): Promise<MailboxContact[]> {
    const query = new URLSearchParams();
    if (params?.limit !== undefined) query.set("limit", String(params.limit));
    if (params?.offset !== undefined) query.set("offset", String(params.offset));
    const qs = query.toString();
    const result = await this.get<{ data: MailboxContact[] }>(
      `/v1/agent-mailboxes/${encodeURIComponent(mailboxId)}/contacts${qs ? `?${qs}` : ""}`,
    );
    return result.data;
  }

  /** Get message/thread volume analytics for a mailbox. */
  async getMailboxAnalytics(mailboxId: string): Promise<MailboxAnalytics> {
    const result = await this.get<{ data: MailboxAnalytics }>(
      `/v1/agent-mailboxes/${encodeURIComponent(mailboxId)}/analytics`,
    );
    return result.data;
  }

  /**
   * Enable/disable the mailbox auto-responder and/or replace its rule set.
   * `rules` is an opaque JSON array of rule objects.
   */
  async updateAutoResponder(
    mailboxId: string,
    params: UpdateAutoResponderParams,
  ): Promise<AutoResponderConfig> {
    const result = await this.patch<{ data: AutoResponderConfig }>(
      `/v1/agent-mailboxes/${encodeURIComponent(mailboxId)}/auto-responder`,
      params,
    );
    return result.data;
  }

  // ---- Pagination Helpers ----

  /**
   * Iterate through a paginated list endpoint one page at a time. The fetcher
   * receives `{ page, per_page }` and must return a {@link PaginatedResponse}.
   * Iteration stops after the last page (`page >= pagination.total_pages`).
   *
   * @example
   * for await (const page of client.paginate((p) => client.listEmails({ ...p, status: "delivered" }))) {
   *   console.log(`page ${page.pagination.page} of ${page.pagination.total_pages}`);
   *   for (const email of page.data) process(email);
   * }
   */
  async *paginate<T>(
    fetcher: (params: { page: number; per_page: number }) => Promise<PaginatedResponse<T>>,
    options?: { perPage?: number; startPage?: number },
  ): AsyncGenerator<PaginatedResponse<T>, void, unknown> {
    const per_page = options?.perPage ?? 50;
    let page = options?.startPage ?? 1;
    while (true) {
      const result = await fetcher({ page, per_page });
      yield result;
      if (page >= result.pagination.total_pages || result.data.length === 0) return;
      page++;
    }
  }

  /**
   * Iterate through every item of a paginated list endpoint, auto-advancing
   * pages as you consume it.
   *
   * @example
   * for await (const email of client.paginateItems((p) => client.listEmails({ ...p, status: "bounced" }))) {
   *   console.log(email.id);
   * }
   */
  async *paginateItems<T>(
    fetcher: (params: { page: number; per_page: number }) => Promise<PaginatedResponse<T>>,
    options?: { perPage?: number; startPage?: number },
  ): AsyncGenerator<T, void, unknown> {
    for await (const page of this.paginate(fetcher, options)) {
      for (const item of page.data) yield item;
    }
  }

  // ---- HTTP Helpers ----

  private buildAnalyticsQuery(query?: AnalyticsQuery): URLSearchParams {
    const params = new URLSearchParams();
    if (query?.period) params.set("period", query.period);
    if (query?.from) params.set("from", query.from);
    if (query?.to) params.set("to", query.to);
    return params;
  }

  private async doFetch(
    method: string,
    path: string,
    body: unknown | undefined,
    options: InternalRequestOptions & { acceptJson: boolean },
  ): Promise<Response> {
    const url = `${this.baseUrl}${path}`;
    // A non-idempotent method is retried only when the body carries an
    // idempotency key the API dedupes on; otherwise a retry after a timeout
    // could send the same email twice.
    const canRetry = IDEMPOTENT_METHODS.has(method) || options.retrySafe === true;
    const maxAttempts = canRetry ? this.maxRetries + 1 : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const isLastAttempt = attempt + 1 >= maxAttempts;
      const { signal, cleanup } = this.buildSignal(options.signal);

      const headers: Record<string, string> = {
        Authorization: `Bearer ${this.apiKey}`,
        "User-Agent": USER_AGENT,
      };
      if (options.acceptJson) headers.Accept = "application/json";

      const init: RequestInit = { method, headers, signal };
      if (body !== undefined) {
        headers["Content-Type"] = "application/json";
        headers.Accept = "application/json";
        init.body = JSON.stringify(body);
      }

      let response: Response;
      try {
        response = await fetch(url, init);
      } catch (err) {
        cleanup();
        if (options.signal?.aborted || isLastAttempt) throw err;
        await this.sleep(this.backoffDelay(attempt, null));
        continue;
      }
      cleanup();

      if (response.ok) return response;

      if (RETRIABLE_STATUSES.has(response.status) && !isLastAttempt) {
        const retryAfter = parseRetryAfterSeconds(response.headers.get("retry-after"));
        await this.sleep(this.backoffDelay(attempt, retryAfter));
        continue;
      }

      throw await EuroMailError.fromResponse(response);
    }

    // Unreachable: the loop either returns, throws, or continues for exactly maxAttempts iterations.
    throw new Error("euromail: retry loop exited without result");
  }

  private buildSignal(userSignal?: AbortSignal): { signal: AbortSignal; cleanup: () => void } {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeout);
    let onUserAbort: (() => void) | null = null;

    if (userSignal) {
      if (userSignal.aborted) {
        controller.abort();
      } else {
        onUserAbort = () => controller.abort();
        userSignal.addEventListener("abort", onUserAbort, { once: true });
      }
    }

    return {
      signal: controller.signal,
      cleanup: () => {
        clearTimeout(timer);
        if (userSignal && onUserAbort) userSignal.removeEventListener("abort", onUserAbort);
      },
    };
  }

  private backoffDelay(attempt: number, retryAfterSeconds: number | null): number {
    if (retryAfterSeconds !== null) {
      return Math.min(retryAfterSeconds * 1000, MAX_RETRY_DELAY_MS);
    }
    const exp = this.retryBaseDelayMs * 2 ** attempt;
    const jitter = Math.random() * this.retryBaseDelayMs;
    return Math.min(exp + jitter, MAX_RETRY_DELAY_MS);
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private requestRaw(method: string, path: string, body?: unknown): Promise<Response> {
    return this.doFetch(method, path, body, { acceptJson: false });
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    options: InternalRequestOptions = {},
  ): Promise<T> {
    const response = await this.doFetch(method, path, body, { ...options, acceptJson: true });
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  private get<T>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>("GET", path, undefined, options);
  }

  private post<T>(path: string, body: unknown, options?: InternalRequestOptions): Promise<T> {
    return this.request<T>("POST", path, body, options);
  }

  private put<T>(path: string, body: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>("PUT", path, body, options);
  }

  private patch<T>(path: string, body: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>("PATCH", path, body, options);
  }

  private delete(path: string, options?: RequestOptions): Promise<void> {
    return this.request<void>("DELETE", path, undefined, options);
  }
}

function parseRetryAfterSeconds(header: string | null): number | null {
  if (!header) return null;
  const asInt = Number.parseInt(header, 10);
  if (!Number.isNaN(asInt)) return asInt;
  const asDate = Date.parse(header);
  if (Number.isNaN(asDate)) return null;
  const seconds = Math.max(0, Math.ceil((asDate - Date.now()) / 1000));
  return seconds;
}
