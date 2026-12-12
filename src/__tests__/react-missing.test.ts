import { createElement } from "react";
import { expect, it, vi } from "vitest";

// The main entry must not load @react-email/render: it is an optional peer,
// and a bundler that sees it in the main entry's graph fails the build of
// every app that does not install it. With the package made unloadable, the
// main entry still imports and sends, and a `react` send points the caller
// at the entry that renders.
vi.mock("@react-email/render", () => {
  throw new Error("Cannot find package '@react-email/render'");
});

const mockFetch = vi.fn();
global.fetch = mockFetch;

it("works without the renderer and points react sends at @euromail/sdk/react", async () => {
  const { EuroMail } = await import("../index.js");
  const client = new EuroMail({ apiKey: "em_test_key" });
  mockFetch.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ data: { id: "email_001" } }),
    headers: new Headers(),
  });

  await client.sendEmail({
    from: "s@example.com",
    to: "a@example.com",
    subject: "W",
    html_body: "<p/>",
  });
  expect(mockFetch).toHaveBeenCalledTimes(1);

  await expect(
    client.sendEmail({
      from: "s@example.com",
      to: "a@example.com",
      subject: "W",
      react: createElement("p", null, "Hi"),
    }),
  ).rejects.toThrow('"@euromail/sdk/react"');
  expect(mockFetch).toHaveBeenCalledTimes(1);
});
