/**
 * Free public business datasets that download with no signup, grouped by the domain pack they suit
 * (links checked 2026-11-27). Portal datasets link a 10,000-row slice, a demo-sized file that audits quickly;
 * larger files say to trim to 10k. Real public data or fictional samples only; licences are on each source's page.
 */
export type FileType = "CSV" | "XLSX" | "ZIP";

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
      {
        name: "Power BI financial sample",
        type: "XLSX",
        url: "https://go.microsoft.com/fwlink/?LinkID=521962",
      },
    ],
  },
  {
    domain: "Accounts payable",
    items: [
      {
        name: "UK Department of Health spending over £25,000",
        type: "CSV",
        url: "https://assets.publishing.service.gov.uk/media/696a5e057b7f37aa8e40233a/dhsc-spending-over-25000-june-2025-amended.csv",
      },
      {
        name: "Buckinghamshire Council spend over £500 (18k rows: trim to 10k)",
        type: "CSV",
        url: "https://www.buckinghamshire.gov.uk/documents/43675/500_report_October_2026.csv",
      },
      {
        name: "Wales Office spend over £500 (messy header)",
        type: "CSV",
        url: "https://assets.publishing.service.gov.uk/media/68f5f42406e6515f7914c7e1/Wales_Office_Spend_over__500_July_2025.csv",
      },
      { name: "Chicago payments, 10k rows", type: "CSV", url: slice("data.cityofchicago.org", "s4vu-giwb") },
      {
        name: "Chicago vendor payments, new arrivals",
        type: "CSV",
        url: slice("data.cityofchicago.org", "gxzc-43gg"),
      },
      {
        name: "Fulton County vendor payments, 10k rows",
        type: "CSV",
        url: slice("data.fultoncountyga.gov", "mxhc-krcg"),
      },
      {
        name: "ACT Government invoices register, 10k rows",
        type: "CSV",
        url: slice("data.act.gov.au", "kzmf-7uhp"),
      },
      { name: "San Francisco spending, 10k rows", type: "CSV", url: slice("data.sf.gov", "n9pm-xkyq") },
      {
        name: "USAspending EPA contracts FY2025 (trim to 10k)",
        type: "ZIP",
        url: "https://files.usaspending.gov/award_data_archive/FY2025_068_Contracts_Full_20261106.zip",
      },
    ],
  },
  {
    domain: "Accounts receivable",
    items: [
      {
        name: "IBM accounts receivable sample",
        type: "CSV",
        url: "https://raw.githubusercontent.com/bcBusinessStats/data1135/master/data-raw/accts_recv_ibm.csv",
      },
      { name: "Texas agency invoices, 10k rows", type: "CSV", url: slice("data.texas.gov", "8hps-ztn4") },
      {
        name: "Northwind orders (malformed rows)",
        type: "CSV",
        url: "https://raw.githubusercontent.com/neo4j-contrib/northwind-neo4j/master/data/orders.csv",
      },
    ],
  },
  {
    domain: "Sales orders",
    items: [
      {
        name: "UCI Online Retail II (1M rows: trim to 10k)",
        type: "ZIP",
        url: "https://archive.ics.uci.edu/static/public/502/online+retail+ii.zip",
      },
      {
        name: "UCI Online Retail (540k rows: trim to 10k)",
        type: "ZIP",
        url: "https://archive.ics.uci.edu/static/public/352/online+retail.zip",
      },
      {
        name: "Tableau Superstore",
        type: "CSV",
        url: "https://raw.githubusercontent.com/leonism/sample-superstore/master/data/superstore.csv",
      },
      {
        name: "AdventureWorks sales (trim to 10k)",
        type: "XLSX",
        url: "https://raw.githubusercontent.com/microsoft/powerbi-desktop-samples/main/AdventureWorks%20Sales%20Sample/AdventureWorks%20Sales.xlsx",
      },
    ],
  },
  {
    domain: "Sales pipeline",
    items: [
      {
        name: "CRM sales opportunities",
        type: "CSV",
        url: "https://raw.githubusercontent.com/nghiant3110/b2b_crm_3/main/b2b_crm_dataset/sales_pipeline.csv",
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
  {
    domain: "Projects & timesheets",
    items: [
      { name: "NY State certified payroll, 10k rows", type: "CSV", url: slice("data.ny.gov", "w2zp-sf2x") },
      {
        name: "Nova Scotia employee absence hours, 10k rows",
        type: "CSV",
        url: slice("data.novascotia.ca", "3kpf-veux"),
      },
      {
        name: "Small timesheet sample",
        type: "CSV",
        url: "https://huggingface.co/datasets/mmm4/osworldnew/resolve/main/timesheet_data.csv",
      },
    ],
  },
];
