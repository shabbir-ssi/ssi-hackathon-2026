import Link from "next/link";
import { opensInNewTab } from "@/lib/product";
import type { Evidence, EvidenceLink } from "./content";

/** A link to an app page, or to a document (the spec or an artifact) that opens in a new tab. */
export function EvidenceAnchor({ link }: { link: EvidenceLink }) {
  const className = "break-words text-accent hover:underline";
  if (!opensInNewTab(link.href)) {
    return (
      <Link href={link.href} className={className}>
        {link.label}
      </Link>
    );
  }
  return (
    <a href={link.href} target="_blank" rel="noopener noreferrer" className={className}>
      {link.label}
    </a>
  );
}

/** Evidence bullets: the claim in plain words, then the page that shows it, when there is one. */
export function EvidenceList({ items }: { items: readonly Evidence[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5 text-sm">
      {items.map((e) => (
        <li key={e.text}>
          {e.text} {e.link ? <EvidenceAnchor link={e.link} /> : null}
        </li>
      ))}
    </ul>
  );
}
