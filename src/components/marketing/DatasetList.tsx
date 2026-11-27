import { ChevronDown } from "lucide-react";
import { DATASETS, DATASETS_ID } from "./datasets";

/** Free public datasets to try, in a collapsed section: "Name (Type) - download", grouped by domain. */
export function DatasetList() {
  const count = DATASETS.reduce((n, g) => n + g.items.length, 0);
  return (
    <details id={DATASETS_ID} className="group scroll-mt-20 rounded-lg border border-line bg-surface">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
        <span>
          Free public datasets to try{" "}
          <span className="font-normal text-muted">· {count} files, no signup</span>
        </span>
        <ChevronDown
          aria-hidden
          className="size-4 shrink-0 text-muted transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="grid gap-5 border-t border-line px-4 py-4 sm:grid-cols-2 lg:grid-cols-3">
        {DATASETS.map((group) => (
          <section key={group.domain} className="space-y-1.5">
            <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">{group.domain}</h3>
            <ul className="space-y-1 text-sm">
              {group.items.map((d) => (
                <li key={d.url}>
                  {d.name} <span className="text-muted">({d.type})</span> -{" "}
                  <a
                    href={d.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-accent hover:underline"
                    aria-label={`Download ${d.name} (${d.type}, opens in a new tab)`}
                  >
                    download
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <p className="border-t border-line px-4 py-3 text-xs text-muted">
        Public data from government open-data portals and well-known fictional samples. Portal datasets link a
        10,000-row slice so audits stay quick; trim larger files to 10,000 rows before uploading. Check each
        source&apos;s licence before reusing it elsewhere.
      </p>
    </details>
  );
}
