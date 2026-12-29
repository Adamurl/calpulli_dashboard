import rates from "./boothPricing2027.json";
import { vendorTypeLabel } from "./vendorDisplay";

export function vendorBoothPrice(
  category: string | null,
  space: string | null,
  year: number,
  today: string,
): number | null {
  if (year !== 2027) return null;
  const type = vendorTypeLabel(category);
  const early = today <= "2026-12-31";
  if (type === "Non-Profit") return (early ? 250 : 300) * 100;
  if (type === "Government") return (early ? 500 : 600) * 100;
  if (type === "Food") return (early ? 1100 : 1250) * 100;
  if (type !== "Arts & Crafts") return null;
  const dimensions = space?.match(
    /^\s*(\d+)\s*(?:ft|['′])?\s*[x×]\s*(\d+)\s*(?:ft|['′])?\s*$/i,
  );
  if (!dimensions) return null;
  const rate = rates.find(
    ({ width, depth }) =>
      width === Number(dimensions[1]) && depth === Number(dimensions[2]),
  );
  if (!rate) return null;
  return (
    (early
      ? rate.december
      : today <= "2027-01-31"
        ? rate.january
        : rate.february) * 100
  );
}
