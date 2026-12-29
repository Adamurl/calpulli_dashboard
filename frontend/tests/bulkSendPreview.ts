import {
  jobTotals,
  type Job,
  type Delivery,
} from "../src/modules/outreach/sendHistoryData";

const vendors = [
  "Agave Paper Studio",
  "Blue Mesa Pottery",
  "Cactus & Clay",
  "Dahlia Textiles",
  "Estrella Prints",
  "Flor de Luna",
  "Golden Maize",
  "Hummingbird Jewelry",
  "Indigo Loom",
  "Jade Leaf Studio",
  "Kite Hill Coffee",
  "Loma Weaving",
];
function batch(
  day: number,
  time: string,
  template_name: string,
  message: string,
  sent: number,
  failed = 0,
  uncertain = 0,
  pending = 0,
) {
  const id = `10000000-0000-4000-8000-0000000000${day}`;
  const start = Date.parse(`2026-12-${day}T${time}:00-08:00`);
  const at = (seconds: number) =>
    new Date(start + seconds * 1000).toISOString();
  const statuses: Delivery["status"][] = [
    ...Array(failed).fill("failed"),
    ...Array(uncertain).fill("uncertain"),
    ...Array(sent).fill("sent"),
    ...Array(pending).fill("queued"),
  ];
  const items: Delivery[] = statuses.map((status, i) => {
    const vendor = vendors[i % vendors.length];
    const branch = 1 + Math.floor(i / vendors.length);
    const name = branch === 1 ? vendor : `${vendor} · Studio ${branch}`;
    const queued = status === "queued";
    return {
      id: `${id.slice(0, -4)}${day}${String(i).padStart(2, "0")}`,
      vendor_name: name,
      recipient: `${vendor.split(" ")[0].toLowerCase()}${branch === 1 ? "" : branch}@example.org`,
      status,
      attempts: queued ? 0 : status === "failed" ? 3 : 1,
      updated_at: at(queued ? 0 : (i + 1) * 7),
      error_code:
        status === "failed"
          ? "provider_rejected"
          : status === "uncertain"
            ? "provider_delivery_uncertain"
            : null,
      message_id: `<sample-${day}-${i}@example.org>`,
      subject: queued ? null : `Mexica New Year 2027 · ${template_name}`,
      body_text: queued
        ? null
        : `Hello ${name},\n\n${message}\n\nThank you,\nMexica New Year Vendor Team`,
    };
  });
  const job: Job = {
    id,
    template_name,
    event_year: 2027,
    template_revision: (day % 4) + 1,
    approved_at: at(0),
    last_sent_at:
      items.filter((item) => item.status === "sent").at(-1)?.updated_at ?? null,
    intended_count: items.length,
    counts: { sent, failed, uncertain, queued: pending, claimed: 0 },
  };
  return { job, items };
}

const batches = [
  batch(
    28,
    "15:24",
    "Invitation to returning vendors",
    "We’d love to welcome you back to Mexica New Year. Please send your updated vendor application by January 15 so we can review your booth request.",
    38,
    2,
    1,
    3,
  ),
  batch(
    27,
    "10:10",
    "Booth payment reminder",
    "We have your application. Please complete your booth payment by January 10 to keep your reservation.",
    26,
    1,
  ),
  batch(
    23,
    "13:45",
    "Returning vendor spot selection",
    "Your booth payment is confirmed. Reply with your preferred location and we’ll check availability.",
    18,
  ),
  batch(
    21,
    "09:15",
    "Food vendors · Permit checklist",
    "Please review your permit checklist before the event. Reply if you need a copy of the food vendor guidelines.",
    12,
    0,
    1,
  ),
  batch(
    19,
    "11:35",
    "Vendor guide and setup times",
    "Setup opens at 7 AM. Please bring your confirmation number to the check-in table.",
    64,
  ),
  batch(
    17,
    "14:05",
    "Application deadline reminder",
    "Applications close on January 15. Please submit your vendor information before then.",
    52,
    3,
  ),
  batch(
    15,
    "08:40",
    "Mexica New Year 2027 · Applications open",
    "Applications for Mexica New Year are open. We look forward to hearing about your work.",
    81,
  ),
];

export function previewResponse(url: URL) {
  const path = url.pathname;
  const detail = batches.find(
    ({ job }) => path === `/api/v1/mny/outreach/jobs/${job.id}/history`,
  );
  if (detail) return detail;
  if (path === "/api/v1/mny/outreach/templates")
    return { items: [], total: 0, limit: 100, offset: 0 };
  if (path !== "/api/v1/mny/outreach/jobs") return null;
  const params = url.searchParams;
  const q = params.get("q")?.trim().toLowerCase() || "";
  const outcome = params.get("outcome");
  const sort = params.get("sort");
  const field =
    sort === "last_sent_at" || sort === "template_name" ? sort : "approved_at";
  const direction = params.get("direction") === "asc" ? 1 : -1;
  const searched = batches
    .map(({ job }) => job)
    .filter((job) => {
      return (
        job.template_name.toLowerCase().includes(q) ||
        String(job.event_year).includes(q)
      );
    });
  const rows = searched
    .filter((job) => {
      const totals = jobTotals([job]);
      if (outcome === "sent") return totals.sent === totals.recipients;
      if (
        outcome === "failed" ||
        outcome === "uncertain" ||
        outcome === "pending"
      )
        return totals[outcome] > 0;
      return true;
    })
    .sort((a, b) => direction * (a[field] ?? "").localeCompare(b[field] ?? ""));
  const offset = Number(params.get("offset") ?? 0);
  const limit = Number(params.get("limit") ?? 10);
  return {
    items: rows.slice(offset, offset + limit),
    total: rows.length,
    has_pending: jobTotals(searched).pending > 0,
    totals: jobTotals(rows),
  };
}
