import { isIP } from "net";

/** Adds https:// to an address typed without a scheme, such as "example.com/page". */
export const normalizeUrl = (value: string): string => {
    const trimmed = value.trim();
    if (!trimmed) return trimmed;
    return /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
};

/** A web address a person could save: http or https, with a dotted host name. */
export const isHttpUrl = (value: string): boolean => {
    try {
        const { protocol, hostname } = new URL(value);
        return (protocol === "http:" || protocol === "https:") && hostname.includes(".") && !hostname.endsWith(".");
    } catch {
        return false;
    }
};

const PRIVATE_IPV4 = [
    /^0\./, /^10\./, /^127\./, /^169\.254\./, /^192\.168\./,
    /^172\.(1[6-9]|2\d|3[01])\./,
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
];

/**
 * Whether the server may fetch this address itself. Refuses local and private hosts, so a
 * saved "link" cannot be used to read services that only this machine can reach.
 * It is a first check, not a complete one: a public name can still point at a private address.
 */
export const isPublicHttpUrl = (value: string): boolean => {
    if (!isHttpUrl(value)) return false;
    const host = new URL(value).hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost")) return false;
    if (isIP(host) === 4) return !PRIVATE_IPV4.some((range) => range.test(host));
    if (isIP(host) === 6) return false;
    return true;
};
