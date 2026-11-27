import Link from "next/link";
import type { Evidence, EvidenceLink } from "./content";

/** A link to an app page, or to an outside page (the GitHub repo) that opens in a new tab. */
export function EvidenceAnchor({ link }: { link: EvidenceLink }) {
  const className = "break-all text-accent hover:underline";
  if (link.href.startsWith("/")) {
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

/** Evidence bullets: the claim in plain words, then the page or file that proves it. */
export function EvidenceList({ items }: { items: readonly Evidence[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5 text-sm">
      {items.map((e) => (
        <li key={e.text}>
          {e.text} <EvidenceAnchor link={e.link} />
        </li>
      ))}
    </ul>
  );
}
