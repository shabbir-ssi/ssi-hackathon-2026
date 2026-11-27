"use client";

import Link from "next/link";
import { Button, buttonClass } from "@/components/ui/Button";
import { retentionText } from "@/lib/product";

/** Shown when the result can't be loaded (for example an expired upload). */
export default function RunError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="max-w-xl space-y-3">
      <h1 className="font-heading text-xl font-semibold">This result couldn’t be loaded.</h1>
      <p className="text-muted">
        It may have expired: uploads and their audits are deleted after {retentionText}.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => retry()}>Try again</Button>
        <Link href="/" className={buttonClass("secondary")}>
          Audit a file
        </Link>
      </div>
    </div>
  );
}
