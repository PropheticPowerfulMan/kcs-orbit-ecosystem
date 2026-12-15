// Round the decimal text once, before converting to binary floating point.
// Scientific notation, signs, mixed separators and unsafe cents are not amounts.
function usdCents(value: string): number | null {
  const text = value.trim().replace(",", ".");
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null;
  const [whole, decimals = ""] = text.split(".");
  const cents = Number((whole || "0") + decimals.padEnd(2, "0").slice(0, 2)) +
    (Number(decimals[2]) >= 5 ? 1 : 0);
  if (!Number.isSafeInteger(cents) || Math.round(cents / 100 * 100) !== cents) return null;
  return cents;
}

export function normalizeUsdInput(value: string): string {
  if (!value.trim()) return "";
  const cents = usdCents(value);
  return cents === null ? value : (cents / 100).toFixed(2);
}

export function parseUsdInput(value: string): number {
  return (usdCents(value) ?? 0) / 100;
}
