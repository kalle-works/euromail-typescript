import { render, toPlainText } from "@react-email/render";
import { EuroMail as BaseEuroMail, type EuroMailConfig } from "./client.js";
import type { ReactRenderer } from "./render-react.js";

export * from "./index.js";

const renderer: ReactRenderer = { render, toPlainText };

/**
 * The euromail client with React Email rendering: every method that takes an
 * HTML body also accepts `react`. Needs `@react-email/render` installed.
 *
 * ```tsx
 * import { EuroMail } from "@euromail/sdk/react";
 * await new EuroMail().sendEmail({ from, to, subject, react: <Welcome /> });
 * ```
 */
export class EuroMail extends BaseEuroMail {
  constructor(config: EuroMailConfig = {}) {
    super(config);
    this.reactRenderer = renderer;
  }
}
