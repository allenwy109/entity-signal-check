export interface CheckRequest {
  companyName: string;
  websiteUrl: string;
  description?: string;
}

export type RuleStatus = 'pass' | 'warn' | 'fail';

export interface RuleResult {
  id: `C${number}`;
  label: string;
  status: RuleStatus;
  summary: string;
  evidence: string[];
}

export interface OrganizationSignal {
  type: string;
  name?: string;
  url?: string;
  sameAs: string[];
}

export interface HomepageSignals {
  title: string;
  metaDescription: string;
  ogSiteName: string;
  firstH1: string;
  organizations: OrganizationSignal[];
  aboutUrl?: string;
  plainText: string;
}

export interface AboutSignals {
  title: string;
  firstH1: string;
  plainText: string;
}

export interface LlmsSignals {
  firstHeadingLine: string;
  text: string;
}

export interface AiCrawlerStatus {
  name: string;
  allowed: boolean;
  matchedRule: string;
}

export interface ExtractedSignals {
  homepage: HomepageSignals;
  about: {
    url?: string;
    status: 'found' | 'not-found' | 'blocked' | 'fetch-failed';
    signals?: AboutSignals;
  };
  llms: {
    url: string;
    status: 'found' | 'not-found' | 'invalid';
    signals?: LlmsSignals;
  };
  robots: {
    url: string;
    status: 'found' | 'missing';
    aiCrawlers: AiCrawlerStatus[];
  };
}

export interface CheckResponse {
  input: CheckRequest;
  checkedUrl: string;
  signals: ExtractedSignals;
  rules: RuleResult[];
  summary: { pass: number; warn: number; fail: number };
  disclaimer: string;
}

export interface FetchResult {
  url: string;
  status: number;
  headers: Headers;
  body: string;
}
