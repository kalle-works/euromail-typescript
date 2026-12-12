import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EuroMail } from "../react.js";

// Requirements for the `react` field:
// 1. The element is rendered in the caller's process; the request carries
//    `html_body` (the rendered markup) and never a `react` key.
// 2. Without an explicit `text_body`, a plain-text part is rendered from the
//    same element, so the message goes out as multipart/alternative.
// 3. An explicit `text_body` is sent as given.
// 4. `react` with `html_body`, or with a stored template, is a caller error
//    raised before any request is made. So is a `react` value that is not an
//    element, and `react` on a template (React escaping breaks MiniJinja).
// 5. Every method that sends an HTML body accepts `react`.
// 6. The HTML and text parts come from one render of the element.

const mockFetch = vi.fn();
global.fetch = mockFetch;

function okResponse(data: unknown = {}) {
  return {
    ok: true,
    status: 200,
    json: async () => ({ data }),
    headers: new Headers(),
  };
}

function sentBody(call = 0): Record<string, unknown> {
  return JSON.parse(mockFetch.mock.calls[call][1].body);
}

function welcomeEmail(name: string) {
  return createElement(
    "html",
    null,
    createElement(
      "body",
      null,
      createElement("h1", null, `Welcome, ${name}`),
      createElement("a", { href: "https://example.com/start" }, "Get started"),
    ),
  );
}

const client = new EuroMail({ apiKey: "em_test_key", maxRetries: 0 });

beforeEach(() => {
  mockFetch.mockReset();
  mockFetch.mockResolvedValue(okResponse({ id: "email_001" }));
});

describe("react field", () => {
  it("sends the rendered markup as html_body and a plain-text part as text_body", async () => {
    await client.sendEmail({
      from: "sender@example.com",
      to: "user@example.com",
      subject: "Welcome",
      react: welcomeEmail("Ada"),
    });

    const body = sentBody();
    expect(body).not.toHaveProperty("react");
    expect(body.html_body).toMatch(/<h1[^>]*>Welcome, Ada<\/h1>/);
    expect(body.html_body).toContain('href="https://example.com/start"');
    expect(typeof body.text_body).toBe("string");
    expect(body.text_body).toMatch(/welcome, ada/i);
    expect(body.text_body).not.toMatch(/<[a-z]/i);
  });

  it("keeps an explicit text_body", async () => {
    await client.sendEmail({
      from: "sender@example.com",
      to: "user@example.com",
      subject: "Welcome",
      react: welcomeEmail("Ada"),
      text_body: "Hand-written text",
    });

    expect(sentBody().text_body).toBe("Hand-written text");
  });

  it.each([
    ["html_body", { html_body: "<p>Hi</p>" }],
    ["template_alias", { template_alias: "welcome" }],
  ])("refuses react together with %s before sending", async (field, extra) => {
    await expect(
      client.sendEmail({
        from: "sender@example.com",
        to: "user@example.com",
        subject: "Welcome",
        react: welcomeEmail("Ada"),
        ...extra,
      }),
    ).rejects.toThrow(field);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("renders each email of a batch from its own element", async () => {
    await client.sendBatch({
      emails: [
        { from: "s@example.com", to: "a@example.com", subject: "W", react: welcomeEmail("Ada") },
        { from: "s@example.com", to: "b@example.com", subject: "W", html_body: "<p>plain</p>" },
        { from: "s@example.com", to: "c@example.com", subject: "W", react: welcomeEmail("Cy") },
      ],
    });

    const emails = sentBody().emails as Record<string, unknown>[];
    expect(emails[0].html_body).toContain("Welcome, Ada");
    expect(emails[1].html_body).toBe("<p>plain</p>");
    expect(emails[1]).not.toHaveProperty("text_body");
    expect(emails[2].html_body).toContain("Welcome, Cy");
    for (const email of emails) expect(email).not.toHaveProperty("react");
  });

  const react = welcomeEmail("Ada");
  it.each<[string, () => Promise<unknown>]>([
    [
      "sendBroadcast",
      () => client.sendBroadcast({ contact_list_id: "l", from_address: "s@example.com", react }),
    ],
    [
      "createNewsletter",
      () =>
        client.createNewsletter({
          list_id: "l",
          subject: "W",
          from_address: "s@example.com",
          react,
        }),
    ],
    ["updateNewsletter", () => client.updateNewsletter("nl_1", { react })],
    [
      "sendMailboxMessage",
      () => client.sendMailboxMessage("mb_1", { to: "a@example.com", subject: "W", react }),
    ],
    ["replyToMessage", () => client.replyToMessage("mb_1", "msg_1", { react })],
    ["replyToThread", () => client.replyToThread("mb_1", "th_1", { react })],
  ])("%s accepts react", async (_method, call) => {
    await call();

    const body = sentBody();
    expect(body).not.toHaveProperty("react");
    expect(body.html_body).toContain("Welcome, Ada");
    expect(body.text_body).toMatch(/welcome, ada/i);
  });

  it.each<[string, () => Promise<unknown>]>([
    [
      "sendBroadcast",
      () =>
        client.sendBroadcast({
          contact_list_id: "l",
          from_address: "s@example.com",
          template_alias: "welcome",
          react,
        }),
    ],
    [
      "createNewsletter",
      () =>
        client.createNewsletter({
          list_id: "l",
          subject: "W",
          from_address: "s@example.com",
          template_id: "tpl_1",
          react,
        }),
    ],
  ])("%s refuses react together with a stored template", async (_method, call) => {
    await expect(call()).rejects.toThrow(/template/);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("derives the text part from the same render as the HTML", async () => {
    let renders = 0;
    function Token() {
      renders += 1;
      return createElement("p", null, `token-${renders}`);
    }
    await client.sendEmail({
      from: "s@example.com",
      to: "a@example.com",
      subject: "W",
      react: createElement(Token),
    });

    const body = sentBody();
    expect(body.html_body).toContain("token-1");
    expect(body.text_body).toContain("token-1");
  });

  it.each([false, null, "", 0])(
    "refuses a react value that is not an element (%s)",
    async (value) => {
      await expect(
        client.sendEmail({
          from: "s@example.com",
          to: "a@example.com",
          subject: "W",
          react: value as never,
        }),
      ).rejects.toThrow("React element");
      expect(mockFetch).not.toHaveBeenCalled();
    },
  );

  it("names the failing email of a batch", async () => {
    await expect(
      client.sendBatch({
        emails: [
          { from: "s@example.com", to: "a@example.com", subject: "W", react },
          { from: "s@example.com", to: "b@example.com", subject: "W", react, html_body: "<p/>" },
        ],
      }),
    ).rejects.toThrow("emails[1]");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it.each<[string, () => Promise<unknown>]>([
    [
      "createTemplate",
      () => client.createTemplate({ alias: "w", name: "W", subject: "W", react } as never),
    ],
    ["updateTemplate", () => client.updateTemplate("tpl_1", { react } as never)],
  ])("%s refuses react", async (_method, call) => {
    await expect(call()).rejects.toThrow("templates do not accept");
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
