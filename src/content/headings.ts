const ELSEWHERE =
  "nav, footer, aside, form, dialog, [role=navigation], [role=complementary], [role=contentinfo], [role=dialog], [aria-hidden=true]";

/** The article's own headings. Those that link away are usually other articles. */
export function readHeadings(): string[] {
  return [...document.querySelectorAll<HTMLElement>("h2, h3, h4")]
    .filter(
      (heading) =>
        !heading.closest(`${ELSEWHERE}, a`) &&
        !heading.querySelector('a[href]:not([href*="#"])') &&
        heading.checkVisibility(),
    )
    .map((heading) => heading.innerText);
}
