import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export class SsrfError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = 'SsrfError';
  }
}

export interface ResolveDeps {
  lookup?: (hostname: string, options: { all: true; verbatim: true }) => Promise<Array<{ address: string; family: number }>>;
}

function ipv4Number(address: string): number | null {
  const parts = address.split('.');
  if (parts.length !== 4) return null;
  const values = parts.map(Number);
  if (values.some((value) => !Number.isInteger(value) || value < 0 || value > 255)) return null;
  return (((values[0]! * 256 + values[1]!) * 256 + values[2]!) * 256 + values[3]!) >>> 0;
}

function inV4Range(value: number, base: string, bits: number): boolean {
  const baseValue = ipv4Number(base)!;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (value & mask) === (baseValue & mask);
}

const blockedV4: Array<[string, number]> = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4]
];

export function isBlockedIpv4(address: string): boolean {
  const value = ipv4Number(address);
  return value === null || blockedV4.some(([base, bits]) => inV4Range(value, base, bits));
}

function parseIpv6(address: string): bigint | null {
  let source = address.toLowerCase().split('%')[0]!;
  if (source.includes('.')) {
    const lastColon = source.lastIndexOf(':');
    const v4 = ipv4Number(source.slice(lastColon + 1));
    if (lastColon < 0 || v4 === null) return null;
    source = `${source.slice(0, lastColon)}:${((v4 >>> 16) & 0xffff).toString(16)}:${(v4 & 0xffff).toString(16)}`;
  }
  const halves = source.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if (halves.length === 1 && left.length !== 8) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 0 || (halves.length === 2 && missing < 1)) return null;
  const groups = [...left, ...Array(missing).fill('0'), ...right];
  if (groups.length !== 8 || groups.some((part) => !/^[0-9a-f]{1,4}$/.test(part))) return null;
  return groups.reduce((value, part) => (value << 16n) | BigInt(`0x${part}`), 0n);
}

function prefixMatches(value: bigint, base: bigint, bits: number): boolean {
  const shift = 128n - BigInt(bits);
  return (value >> shift) === (base >> shift);
}

const blockedV6: Array<[string, number]> = [
  ['::', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64],
  ['2001:db8::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]
];

export function isBlockedIp(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return isBlockedIpv4(address);
  if (family !== 6) return true;
  const value = parseIpv6(address);
  if (value === null) return true;
  const mappedBase = parseIpv6('::ffff:0:0')!;
  if (prefixMatches(value, mappedBase, 96)) {
    const mapped = Number(value & 0xffffffffn);
    const dotted = `${mapped >>> 24}.${(mapped >>> 16) & 255}.${(mapped >>> 8) & 255}.${mapped & 255}`;
    return isBlockedIpv4(dotted);
  }
  return blockedV6.some(([base, bits]) => prefixMatches(value, parseIpv6(base)!, bits));
}

export async function validateAndResolveUrl(rawUrl: string, deps: ResolveDeps = {}): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SsrfError('Website URL is not a valid URL.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new SsrfError('Only http and https URLs are allowed.');
  if (url.username || url.password) throw new SsrfError('URLs with embedded credentials are not allowed.');
  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local') || hostname.endsWith('.internal') || hostname === 'ip6-localhost' || hostname === 'ip6-loopback') {
    throw new SsrfError('Local and internal hostnames are not allowed.');
  }
  if (isIP(hostname)) {
    if (isBlockedIp(hostname)) throw new SsrfError('Private, local, reserved, and non-public IP addresses are not allowed.');
    return url;
  }
  let addresses: Array<{ address: string; family: number }>;
  try {
    const resolver = deps.lookup ?? ((name: string, options: { all: true; verbatim: true }) => dnsLookup(name, options));
    addresses = await resolver(hostname, { all: true, verbatim: true });
  } catch {
    throw new SsrfError('The website hostname could not be resolved.');
  }
  if (addresses.length === 0) throw new SsrfError('The website hostname did not resolve to an IP address.');
  if (addresses.some(({ address }) => isBlockedIp(address))) throw new SsrfError('The website hostname resolves to a private, local, reserved, or non-public IP address.');
  return url;
}
