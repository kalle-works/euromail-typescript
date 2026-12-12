import type { ReactEmailElement } from "./types.js";

/**
 * The two functions of `@react-email/render` the SDK uses. The main entry
 * never imports that package; `@euromail/sdk/react` supplies them, so
 * bundlers only see the optional peer when the caller asked for it.
 */
export interface ReactRenderer {
  render(node: ReactEmailElement): Promise<string>;
  toPlainText(html: string): string;
}

/** Body fields a `react` element replaces. */
interface ReactBody {
  react?: ReactEmailElement | null;
  html_body?: string | null;
  text_body?: string | null;
}

function isGiven(value: unknown): boolean {
  return value !== undefined && value !== null;
}

/**
 * Replaces `params.react` with `html_body`, plus a plain-text `text_body`
 * derived from that HTML unless the caller gave a non-empty one. The element
 * is rendered once, so both parts come from the same render. Params without
 * `react` are returned unchanged.
 *
 * Caller errors, raised before any request: `react` that is not an element
 * (`cond && <X />` with a false `cond`, for example), `react` without a
 * renderer, and `react` together with `html_body` or a field in `exclusive`.
 */
export async function renderReact<T extends ReactBody>(
  params: T,
  renderer: ReactRenderer | undefined,
  exclusive: readonly (keyof T & string)[] = [],
): Promise<Omit<T, "react">> {
  if (params.react === undefined) return params;
  const { react, ...rest } = params;
  if (react === null || typeof react !== "object") {
    throw new TypeError(`euromail: \`react\` must be a React element, got ${String(react)}`);
  }
  for (const field of ["html_body", ...exclusive] as const) {
    if (isGiven((rest as Record<string, unknown>)[field])) {
      throw new Error(`euromail: pass either \`react\` or \`${field}\`, not both`);
    }
  }
  if (renderer === undefined) {
    throw new Error(
      'euromail: to send `react`, import EuroMail from "@euromail/sdk/react" and install @react-email/render.',
    );
  }
  const html = await renderer.render(react);
  const text = rest.text_body ? rest.text_body : renderer.toPlainText(html);
  return { ...rest, html_body: html, text_body: text };
}
