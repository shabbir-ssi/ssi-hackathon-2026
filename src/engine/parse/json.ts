import type { Table } from "../dataset/types";
import { parseSafeJson } from "../safety/json";
import { findRecordArrays, tablesFromRecords } from "./records";

/** JSON: arrays of objects become tables; nested arrays become linked child tables. */
export function parseJson(text: string, name: string): Table[] {
  const root = parseSafeJson(text.replace(/^﻿/, ""));
  return findRecordArrays(root, name).flatMap((found) =>
    tablesFromRecords(found.records, found.name, found.path),
  );
}
