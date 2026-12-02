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
  if (type === "Arts & Crafts") {
    const dimensions = space?.match(
      /^\s*10\s*(?:ft|['′])?\s*[x×]\s*(10|15|20)\s*(?:ft|['′])?\s*$/i,
    );
    if (!dimensions) return null;
    const prices: Record<string, [number, number, number]> = {
      "10": [500, 550, 600],
      "15": [750, 855, 900],
      "20": [950, 1050, 1200],
    };
    return (
      prices[dimensions[1]][early ? 0 : today <= "2027-01-28" ? 1 : 2] * 100
    );
  }
  return null;
}
