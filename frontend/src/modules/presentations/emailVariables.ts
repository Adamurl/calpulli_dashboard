import type { Inquiry } from "./types";

export function presentationEmailVariables(
  item: Inquiry,
): Record<string, string> {
  return {
    Name: item.name,
    Organization: item.organization,
    "Event Description": item.title,
    "Presentation Details": item.title,
    "Requested Date": item.date,
    Location: item.location,
  };
}
