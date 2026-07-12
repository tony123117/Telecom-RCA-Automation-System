export type Network = "2G" | "3G" | "4G";

export type SiteRow = {
  "Site ID": string;
  "Cell ID"?: string;
  BSC?: string;
  "Site Classification"?: string;
  "Tower Partner"?: string;
  State: string;
  Zone?: string;
  Region?: string;
  availability: number;
  DOWNTIME: number;
  Vendor: string;
  Network: Network;
  _short_duration?: boolean; // availability 98.96–99% → downtime ≤ 15 mins
};

export type RcaEvent = {
  site_id: string;
  partner: string;
  description: string;
  duration_mins: number | null;
  is_cascaded: boolean;
  root_site: string | null;
  fme_override?: string;
  _duration_only?: boolean;
  _short_duration?: boolean;
};

export type ReviewRow = SiteRow & {
  "RCA CATEGORY": string;
  "RCA BUCKET": string;
  "High Level Bucket": string;
  DETAILS: string;
  FME: string;
  "ACTION PLAN": string;
  "LINKS AFFECTING": string;
  _source: string;
  _reason?: string;
  _confidence?: number;
  _conflict?: string;
  _duration_only?: boolean;
};

export type WizardState = {
  rnaFile: File | null;
  rnaArrayBuffer: ArrayBuffer | null;
  rnaFileName: string;
  reportDate: string;
  networks: Network[];
  states: string[];
  threshold: number;
  filtered: Record<Network, SiteRow[]>;
  flatSites: SiteRow[];
  rcaMode: "text" | "excel";
  rcaText: string;
  rcaExcelFile: File | null;
  reviewRows: ReviewRow[];
};