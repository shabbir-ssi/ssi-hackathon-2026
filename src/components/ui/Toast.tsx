"use client";

/** An inline status message announced to screen readers; tone "bad" for errors. */
export function Toast({ message, tone = "info" }: { message: string | null; tone?: "info" | "bad" }) {
  if (!message) return null;
  return (
    <p
      role={tone === "bad" ? "alert" : "status"}
      className={`rounded-md px-3 py-2 text-sm ${tone === "bad" ? "bg-bad-soft text-bad" : "bg-accent-soft text-accent"}`}
    >
      {message}
    </p>
  );
}
