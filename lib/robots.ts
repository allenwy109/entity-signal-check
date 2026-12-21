import type { AiCrawlerStatus } from './types.js';

interface Directive { kind: 'allow' | 'disallow'; value: string; text: string }
interface Group { agents: string[]; rules: Directive[] }

function parseRobots(text: string): Group[] {
  const groups: Group[] = [];
  let agents: string[] = [];
  let rules: Directive[] = [];
  const flush = () => {
    if (agents.length) groups.push({ agents, rules });
    agents = [];
    rules = [];
  };
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const match = /^([\w-]+)\s*:\s*(.*)$/.exec(line);
    if (!match) continue;
    const field = match[1]!.toLowerCase();
    const value = match[2]!.trim();
    if (field === 'user-agent') {
      if (rules.length) flush();
      agents.push(value.toLowerCase());
    } else if ((field === 'allow' || field === 'disallow') && agents.length) {
      rules.push({ kind: field, value, text: `${field === 'allow' ? 'Allow' : 'Disallow'}: ${value}` });
    }
  }
  flush();
  return groups;
}

function ruleMatches(pattern: string, path: string): boolean {
  if (!pattern) return false;
  const anchored = pattern.endsWith('$');
  const core = anchored ? pattern.slice(0, -1) : pattern;
  const escaped = core.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}${anchored ? '$' : ''}`).test(path);
}

function specificity(pattern: string): number {
  return pattern.replace(/\$$/, '').replace(/\*/g, '').length;
}

export interface RobotsDecision { allowed: boolean; matchedRule: string }

export function getPathDecision(robotsTxt: string, userAgent: string, path: string): RobotsDecision {
  const groups = parseRobots(robotsTxt);
  const agent = userAgent.toLowerCase();
  const exact = groups.filter((group) => group.agents.includes(agent));
  const selected = exact.length ? exact : groups.filter((group) => group.agents.includes('*'));
  const matches = selected.flatMap((group) => group.rules).filter((rule) => ruleMatches(rule.value, path));
  if (!matches.length) return { allowed: true, matchedRule: 'No matching rule' };
  matches.sort((a, b) => specificity(b.value) - specificity(a.value) || (a.kind === 'allow' ? -1 : 1));
  const winner = matches[0]!;
  return { allowed: winner.kind === 'allow', matchedRule: winner.text };
}

export function isPathAllowed(robotsTxt: string, userAgent: string, path: string): boolean {
  return getPathDecision(robotsTxt, userAgent, path).allowed;
}

export const AI_CRAWLERS = ['GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended'] as const;

export function evaluateAiCrawlers(robotsTxt: string): AiCrawlerStatus[] {
  return AI_CRAWLERS.map((name) => {
    const decision = getPathDecision(robotsTxt, name, '/');
    return { name, allowed: decision.allowed, matchedRule: decision.matchedRule };
  });
}
