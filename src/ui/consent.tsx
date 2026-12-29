import type { ReactNode } from "react";

const SITE_URL: string =
  import.meta.env.VITE_SITE_URL || "https://rijul-mahajan.github.io/lucidpages/";

/** What agreeing means. Shown beside every button that agrees to the free models. */
export function ConsentTerms() {
  return (
    <p>
      By agreeing, you accept this and the <PolicyLink page="terms">Terms</PolicyLink>, and confirm
      you're 18 or older. Read the <PolicyLink page="privacy">Privacy Policy</PolicyLink>.
    </p>
  );
}

function PolicyLink({ page, children }: { page: "privacy" | "terms"; children: ReactNode }) {
  return (
    <a
      href={`${SITE_URL.replace(/\/*$/, "/")}${page}.html`}
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
    </a>
  );
}
