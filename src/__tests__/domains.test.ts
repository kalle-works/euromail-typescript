import { beforeEach, describe, expect, it, vi } from "vitest";
import { EuroMail } from "../client.js";
import type { Domain } from "../types.js";

const mockFetch = vi.fn();
global.fetch = mockFetch;

beforeEach(() => {
  mockFetch.mockReset();
});

function domainResponse(requireTls: boolean): { data: Partial<Domain> } {
  return { data: { id: "dom_1", domain: "mail.example.com", require_tls: requireTls } };
}

function respondWith(body: unknown) {
  mockFetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    json: async () => body,
    headers: new Headers(),
  });
}

describe("updateDomain", () => {
  it("PATCHes only the given settings and returns the updated domain", async () => {
    const client = new EuroMail({ apiKey: "em_test_key", maxRetries: 0 });
    respondWith(domainResponse(true));

    const domain = await client.updateDomain("dom_1", { require_tls: true });

    const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.euromail.dev/v1/domains/dom_1");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body as string)).toEqual({ require_tls: true });
    expect(domain.require_tls).toBe(true);
  });
});

it("sends both account tracking flags including false", async () => {
  const client = new EuroMail({ apiKey: "test", maxRetries: 0 });
  const settings = { open_tracking: false, click_tracking: true };
  respondWith({ data: settings });
  expect(await client.setAccountTracking(settings)).toEqual(settings);
  const [url, init] = mockFetch.mock.calls[0];
  expect(new URL(url).pathname).toBe("/v1/account/tracking");
  expect(init.method).toBe("PUT");
  expect(JSON.parse(init.body)).toEqual(settings);
});

it("changes the sending subdomain and can explicitly enable spam webhooks", async () => {
  const client = new EuroMail({ apiKey: "test", maxRetries: 0 });
  respondWith({ data: { sending_subdomain: "mail" } });
  respondWith({ data: { skip_spam_webhooks: false } });
  expect((await client.updateSendingSubdomain("a/b", "mail")).sending_subdomain).toBe("mail");
  expect((await client.updateMailbox("a/b", false)).skip_spam_webhooks).toBe(false);
  expect(
    mockFetch.mock.calls.map(([url, init]) => [
      new URL(url).pathname,
      init.method,
      JSON.parse(init.body),
    ]),
  ).toEqual([
    ["/v1/domains/a%2Fb/sending-subdomain", "PUT", { sending_subdomain: "mail" }],
    ["/v1/agent-mailboxes/a%2Fb", "PATCH", { skip_spam_webhooks: false }],
  ]);
});
