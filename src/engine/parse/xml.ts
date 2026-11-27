import { XMLParser } from "fast-xml-parser";
import type { Table } from "../dataset/types";
import { assertSafeXml } from "../safety/xml";
import { findRecordArrays, tablesFromRecords } from "./records";

/** XML: repeating elements become rows; attributes (`@name`) and child elements become columns. */
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  textNodeName: "value",
  processEntities: false,
  parseTagValue: false,
  parseAttributeValue: false,
  ignoreDeclaration: true,
  ignorePiTags: true,
});

function toXPath(path: string): string {
  return path === "$" ? "/" : path.replace(/^\$\./, "/").replaceAll(".", "/");
}

export function parseXml(text: string, name: string): Table[] {
  const clean = text.replace(/^﻿/, "");
  assertSafeXml(clean);
  const root: unknown = parser.parse(clean);
  return findRecordArrays(root, name).flatMap((found) =>
    tablesFromRecords(found.records, found.name, toXPath(found.path)),
  );
}
