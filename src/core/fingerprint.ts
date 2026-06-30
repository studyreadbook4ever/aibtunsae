import type { FingerprintGroup, FingerprintSource, FingerprintSummary, HmacSigner, RegionSource } from "./types";
import { hmacSha256Hex } from "../utils/crypto";

export interface CreateFingerprintGroupOptions {
  secret: string;
  signer?: HmacSigner;
}

export async function createFingerprintGroup(
  source: FingerprintSource,
  options: CreateFingerprintGroupOptions
): Promise<FingerprintGroup> {
  const summary = normalizeFingerprintSource(source);
  const material = serializeFingerprintSummary(summary);
  const signer = options.signer ?? hmacSha256Hex;
  const digest = await signer(options.secret, material);

  return {
    fingerprintGroupKey: `fpg_${digest}`,
    summary,
    material
  };
}

export function normalizeFingerprintSource(source: FingerprintSource): FingerprintSummary {
  const parsed = parseUserAgent(source.userAgent);

  return {
    ipRange: normalizeToken(source.ipRange ?? ipToCoarseRange(source.ipAddress), "unknown-ip-range"),
    asnOrIsp: normalizeToken(source.asn ?? source.isp, "unknown-network"),
    region: normalizeToken(normalizeRegion(source.region), "unknown-region"),
    browserFamily: normalizeToken(source.browserFamily ?? parsed.browserFamily, "unknown-browser"),
    deviceFamily: normalizeToken(source.deviceFamily ?? parsed.deviceFamily, "unknown-device")
  };
}

export function serializeFingerprintSummary(summary: FingerprintSummary): string {
  return [
    `ip_range=${summary.ipRange}`,
    `asn_or_isp=${summary.asnOrIsp}`,
    `region=${summary.region}`,
    `browser=${summary.browserFamily}`,
    `device=${summary.deviceFamily}`
  ].join("|");
}

export function ipToCoarseRange(ipAddress?: string): string {
  if (!ipAddress) {
    return "unknown-ip-range";
  }

  const trimmed = ipAddress.trim();
  const ipv4Match = trimmed.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const first = Number(ipv4Match[1]);
    const second = Number(ipv4Match[2]);
    const third = Number(ipv4Match[3]);
    if ([first, second, third].every((part) => Number.isInteger(part) && part >= 0 && part <= 255)) {
      return `${first}.${second}.${third}.0/24`;
    }
  }

  if (trimmed.includes(":")) {
    const expanded = trimmed
      .toLowerCase()
      .split(":")
      .filter((part) => part.length > 0)
      .slice(0, 4);
    if (expanded.length > 0) {
      return `${expanded.join(":")}::/64`;
    }
  }

  return "unknown-ip-range";
}

function normalizeRegion(region?: RegionSource | string): string | undefined {
  if (!region) {
    return undefined;
  }

  if (typeof region === "string") {
    return region;
  }

  return [region.country, region.region, region.city].filter(Boolean).join("/");
}

function normalizeToken(value: string | undefined, fallback: string): string {
  const normalized = value?.trim().toLowerCase().replace(/\s+/g, "-");
  return normalized && normalized.length > 0 ? normalized : fallback;
}

function parseUserAgent(userAgent?: string): { browserFamily?: string; deviceFamily?: string } {
  if (!userAgent) {
    return {};
  }

  const ua = userAgent.toLowerCase();
  const browserFamily = ua.includes("edg/")
    ? "edge"
    : ua.includes("firefox/")
      ? "firefox"
      : ua.includes("samsungbrowser/")
        ? "samsung-browser"
        : ua.includes("chrome/") || ua.includes("crios/")
          ? "chrome"
          : ua.includes("safari/")
            ? "safari"
            : "unknown-browser";

  const deviceFamily = ua.includes("bot") || ua.includes("crawler")
    ? "bot"
    : ua.includes("ipad") || ua.includes("tablet")
      ? "tablet"
      : ua.includes("mobile") || ua.includes("iphone") || ua.includes("android")
        ? "mobile"
        : "desktop";

  return { browserFamily, deviceFamily };
}
