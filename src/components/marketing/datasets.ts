/**
 * Free public business datasets that download with no signup, grouped by the domain pack they suit
 * (links checked 2026-11-27). Portal datasets link a 10,000-row slice, a demo-sized file that audits quickly;
 * larger files say to trim to 10k. Real public data or fictional samples only; licences are on each source's page.
 * CSV only, because only CSV files can be uploaded (spec §9 #10).
 */
export type FileType = "CSV";

/** Anchor id of the datasets section, so the upload card can jump to it. */
export const DATASETS_ID = "datasets";

export interface Dataset {
  name: string;
  type: FileType;
  url: string;
}

export interface DatasetGroup {
  domain: string;
  items: Dataset[];
}

/** A 10,000-row CSV slice of a Socrata open-data portal dataset. */
const slice = (domain: string, id: string) => `https://${domain}/resource/${id}.csv?$limit=10000`;

export const DATASETS: DatasetGroup[] = [
  {
    domain: "General ledger",
    items: [
      {
        name: "Pittsburgh city checkbook, 10k rows",
        type: "CSV",
        url: slice("fiscalfocus.pittsburghpa.gov", "t8t2-4b5n"),
      },
      { name: "Baton Rouge open checkbook, 10k rows", type: "CSV", url: slice("data.brla.gov", "7qhq-wwsg") },
      {
        name: "Connecticut expenditures ledger, 10k rows",
        type: "CSV",
        url: slice("data.ct.gov", "ajdm-rvz7"),
      },
    ],
  },
  {
    domain: "Sales orders",
    items: [
      {
        name: "Tableau Superstore",
        type: "CSV",
        url: "https://raw.githubusercontent.com/leonism/sample-superstore/master/data/superstore.csv",
      },
      {
        name: "Northwind order lines",
        type: "CSV",
        url: "https://raw.githubusercontent.com/neo4j-contrib/northwind-neo4j/master/data/order-details.csv",
      },
    ],
  },
  {
    domain: "HR",
    items: [
      {
        name: "IBM HR attrition",
        type: "CSV",
        url: "https://raw.githubusercontent.com/IBM/employee-attrition-aif360/master/data/emp_attrition.csv",
      },
      {
        name: "Montgomery County employee salaries",
        type: "CSV",
        url: slice("data.montgomerycountymd.gov", "2nq6-auk8"),
      },
      { name: "Seattle city wages", type: "CSV", url: slice("data.seattle.gov", "2khk-5ukd") },
      {
        name: "NYC citywide payroll, 10k rows",
        type: "CSV",
        url: slice("data.cityofnewyork.us", "k397-673e"),
      },
      {
        name: "UK gender pay gap, 2024 (16k rows: trim to 10k)",
        type: "CSV",
        url: "https://gender-pay-gap.service.gov.uk/viewing/download-data/2024",
      },
    ],
  },
];
