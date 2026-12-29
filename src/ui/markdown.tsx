import type { Element, Root } from "hast";
import { TextQuote } from "lucide-react";
import { memo, useMemo, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Proof } from "../core/proofs";
import { formatTime } from "../core/text";

const components: Components = {
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
  table: ({ children }) => (
    <div className="table">
      <table>{children}</table>
    </div>
  ),
};

interface Props {
  children: string;
  proofs?: Proof[];
  onShow?: (proof: Proof) => void;
}

/**
 * Renders model output. Images are dropped: a hostile page could otherwise have the
 * model emit one whose address carries your data to someone else's server.
 */
export const Markdown = memo(function Markdown({ children, proofs, onShow }: Props) {
  const withProofs = useMemo<Components>(
    () => ({
      ...components,
      cite: ({ node }) => {
        const proof = proofs?.[Number(node?.properties.dataProof)];
        return proof && <ProofLink proof={proof} onShow={onShow} />;
      },
    }),
    [proofs, onShow],
  );
  return (
    <div className="prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={proofs?.length ? [[attachProofs, proofs]] : []}
        disallowedElements={["img"]}
        components={withProofs}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
});

/** Puts each proof at the end of the paragraph or bullet it belongs to. */
function attachProofs(proofs: Proof[]) {
  return (tree: Root) => {
    const blocks = tree.children
      .filter((node) => node.type === "element")
      .flatMap((node) =>
        node.tagName === "ul" || node.tagName === "ol"
          ? node.children.filter((child) => child.type === "element")
          : node.tagName === "p"
            ? [node]
            : [],
      );
    proofs.forEach((proof, index) => {
      const block = blocks.find(
        ({ position }) =>
          position && position.start.line <= proof.line && proof.line <= position.end.line,
      );
      if (!block) return;
      const paragraph = block.children.findLast(
        (child): child is Element => child.type === "element" && child.tagName === "p",
      );
      const { children } = paragraph ?? block;
      // Kept on one line with the last word, so that a line never starts with the button.
      const last = children.findLastIndex((child) => child.type !== "text" || child.value.trim());
      const end = children[last];
      const [, before = "", word = ""] =
        end?.type === "text" ? (/^([^]*?)(\S{0,24})\s*$/.exec(end.value) ?? []) : [];
      if (end?.type === "text") end.value = before;
      children.splice(last + 1, 0, {
        type: "element",
        tagName: "span",
        properties: { className: ["proven"] },
        children: [
          { type: "text", value: word },
          {
            type: "element",
            tagName: "cite",
            properties: { dataProof: index },
            children: [],
          },
        ],
      });
    });
  };
}

function ProofLink({ proof, onShow }: { proof: Proof; onShow?: (proof: Proof) => void }) {
  const [open, setOpen] = useState(false);
  if (!proof.found) return <span className="unproven">No matching passage found</span>;
  const { quote, page, seconds, from } = proof;
  const at = page ? `p. ${page}` : seconds === undefined ? "" : formatTime(seconds);
  const title =
    from && (from.title.length > 24 ? `${from.title.slice(0, 22).trim()}…` : from.title);
  const place = [title, at].filter(Boolean).join(", ");
  return (
    <>
      <button
        type="button"
        className="proof"
        aria-expanded={open}
        aria-label={
          place ? `Show source, ${[from?.title, at].filter(Boolean).join(", ")}` : "Show on page"
        }
        title={quote}
        onClick={() => {
          setOpen(!open);
          if (!open) onShow?.(proof);
        }}
      >
        <TextQuote aria-hidden="true" />
        {place}
      </button>
      {open && <q className="passage">{quote}</q>}
    </>
  );
}
