/**
 * What a column's name says about how it may be aggregated or what it holds. One copy, used by the cube
 * validator and the detectors, so "is this a rate?" has one answer everywhere.
 */

/** A level at a point in time (balance, headcount): summing it across periods double-counts. */
export const LEVEL_NAME =
  /(balance|headcount|head_count|inventory|stock|on_hand|outstanding|fte|capacity|backlog)/i;

/** A rate or unit value: summing it is meaningless; it is averaged or rebuilt from parts. */
export const RATE_NAME = /(rate|ratio|pct|percent|margin|price|unit_cost|score|tenure|age|avg|average)(_|$)/i;

/** An identifier or code: never a number to add up, and never a date. */
export const ID_NAME = /(^|_)(id|code|sku|part|ref|zip|postcode|number|no)(_|$)/i;

/** A total or subtotal row label. */
export const TOTAL_LABEL = /^(grand\s+)?(sub)?totals?\b|^sum$/i;
