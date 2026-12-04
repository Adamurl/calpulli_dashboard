export const vendorCategoryOptions = [
  ["FOOD", "Food"],
  ["ARTS_CRAFTS", "Arts & Crafts"],
  ["DANZANTE", "Danzante"],
  ["NON_PROFIT", "Non-Profit"],
  ["SCHOOL", "School"],
  ["CORP", "Corporation"],
  ["TRIBAL", "Tribal"],
  ["GOVT", "Government"],
] as const;

function categoryKey(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

const categoryLabels = new Map<string, string>([
  ...vendorCategoryOptions.flatMap(([key, label]) => [
    [categoryKey(key), label] as const,
    [categoryKey(label), label] as const,
  ]),
  ["ac", "Arts & Crafts"],
  ["artsandcrafts", "Arts & Crafts"],
  ["danzantes", "Danzante"],
  ["foodhold", "Food"],
]);

export function vendorTypeLabel(category: string | null): string | null {
  const value = category?.trim().replace(/\s+/g, " ");
  if (!value) return null;
  if (["hold", "other", "small"].includes(categoryKey(value))) return null;
  return (
    categoryLabels.get(categoryKey(value)) ??
    value
      .replace(/[_-]+/g, " ")
      .toLowerCase()
      .replace(/\b\p{L}/gu, (letter) => letter.toUpperCase())
  );
}

export function vendorTypeOptions(categories: (string | null)[]) {
  const supported = new Set<string>(
    vendorCategoryOptions.map(([, label]) => label),
  );
  return [
    ...new Set(
      categories
        .map(vendorTypeLabel)
        .filter((value) => value !== null)
        .filter((value) => supported.has(value)),
    ),
  ].sort((a, b) => a.localeCompare(b));
}

export function vendorAddressLines(address: string | null): string[] {
  if (!address?.trim()) return [];
  const lines = address
    .split(/\r?\n|,/)
    .map((line) => line.trim().replace(/\s+/g, " "))
    .filter(Boolean);
  const last = lines.at(-1);
  if (
    last &&
    lines.length >= 3 &&
    /^[a-z]{2}\s+\d{5}(?:-\d{4})?$/i.test(last)
  ) {
    const city = lines[lines.length - 2];
    lines.splice(
      -2,
      2,
      `${city}, ${last.replace(/^[a-z]{2}/i, (state) => state.toUpperCase())}`,
    );
  }
  return lines;
}
