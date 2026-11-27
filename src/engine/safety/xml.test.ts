import { describe, expect, it } from "vitest";
import { ValidationError } from "@/lib/errors";
import { parseFile } from "../parse/index";

const enc = (text: string) => new TextEncoder().encode(text);

describe("XML safety (T-2)", () => {
  it("rejects a billion-laughs DOCTYPE before parsing", async () => {
    const lol = `<?xml version="1.0"?><!DOCTYPE l [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;&a;">]><r><e>&b;</e></r>`;
    await expect(parseFile(enc(lol), "x.xml")).rejects.toThrow(/DOCTYPE/);
  });

  it("rejects an external entity (XXE)", async () => {
    const xxe = `<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]><r>&x;</r>`;
    await expect(parseFile(enc(xxe), "x.xml")).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects nesting deeper than 10", async () => {
    const deep = `${"<a>".repeat(11)}x${"</a>".repeat(11)}`;
    await expect(parseFile(enc(deep), "x.xml")).rejects.toThrow(/deeper than 10/);
  });

  it("accepts nesting of exactly 10", async () => {
    const ok = `${"<a>".repeat(9)}<b>1</b><b>2</b>${"</a>".repeat(9)}`;
    await expect(parseFile(enc(ok), "x.xml")).resolves.toBeDefined();
  });
});
