import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Info, Minus, Plus, RotateCcw } from "lucide-react";
import { PreviewCard } from "@base-ui/react/preview-card";
import { Kbd, KbdGroup } from "../../../shared/ui/kbd";
import { z } from "zod";
import {
  vendorYears,
  type VendorRoute,
  type VendorYear,
} from "../../../app/navigation";
import { useVendorResource } from "../hooks/useVendorResource";
import { vendorStatisticsPath, vendorStatsSchema } from "../api/vendorApi";
import { VendorStatistics } from "../pages/VendorsWorkspace";
import { MAP_SPOT_LAYOUTS } from "./spotLayout";
import { AcceptedVendors } from "./AcceptedVendors";
import { Skeleton } from "../../../shared/components/Skeleton";
import parkMap from "./park-map.jpg";
import "./spotAssignments.css";

const MIN_ZOOM = 1;
const MAX_ZOOM = 2.5;
const INITIAL_ZOOM = 1.5;

const spotsSchema = z.object({
  event_year: z.number().int(),
  inventory_available: z.boolean(),
  spots: z.array(
    z.object({
      id: z.string(),
      label: z.string().nullable(),
      status: z.string(),
      rear_extension_allowed: z.boolean().optional(),
      price: z.number().finite().nullable(),
      vendors: z.array(
        z.object({
          id: z.string(),
          business_name: z.string().nullable(),
          category: z.string().nullable(),
        }),
      ),
    }),
  ),
});
type Spot = z.infer<typeof spotsSchema>["spots"][number];
const layoutSchema = z.object({
  event_year: z.number().int(),
  source_year: z.number().int().optional(),
  map: z
    .object({
      left: z.number(),
      top: z.number(),
      width: z.number().positive(),
      height: z.number().positive(),
    })
    .nullable(),
  positions: z.array(
    z.object({
      id: z.string(),
      label: z.string().nullable(),
      left: z.number(),
      top: z.number(),
      width: z.number().positive(),
      height: z.number().positive(),
      rotation: z.number(),
    }),
  ),
});

function spotState(
  spot: Spot | undefined,
): "unknown" | "free" | "assigned" | "unavailable" {
  if (!spot) return "unknown";
  if (
    spot.vendors.length ||
    spot.status === "reserved" ||
    spot.status === "paid"
  )
    return "assigned";
  if (spot.status === "free") return "free";
  return "unavailable";
}

export function SpotAssignments({
  navigateVendor,
  initialYear = vendorYears[0],
}: {
  navigateVendor: (route: VendorRoute) => void;
  initialYear?: VendorYear;
}) {
  const [year, setYear] = useState<VendorYear>(initialYear);
  const [selected, setSelected] = useState<string | null>(null);
  const [zoom, setZoom] = useState(INITIAL_ZOOM);
  const [helpOpen, setHelpOpen] = useState(false);
  const [mapWidth, setMapWidth] = useState(0);
  const [resetCount, setResetCount] = useState(0);
  const [imageStatus, setImageStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const viewportRef = useRef<HTMLDivElement>(null);
  const spotsRef = useRef<SVGGElement>(null);
  const zoomAnchor = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
    oldZoom: number;
  } | null>(null);
  const drag = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.shiftKey) return;
      const delta = event.deltaY || event.deltaX;
      if (delta === 0) return;
      event.preventDefault();
      const bounds = viewport.getBoundingClientRect();
      const x = event.clientX - bounds.left;
      const y = event.clientY - bounds.top;
      setZoom((current) => {
        const next = Math.min(
          MAX_ZOOM,
          Math.max(MIN_ZOOM, current + (delta > 0 ? 0.1 : -0.1)),
        );
        if (next !== current)
          zoomAnchor.current = {
            x,
            y,
            left: viewport.scrollLeft,
            top: viewport.scrollTop,
            oldZoom: current,
          };
        return next;
      });
    };
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      viewport.removeEventListener("wheel", onWheel);
    };
  }, []);
  useLayoutEffect(() => {
    const anchor = zoomAnchor.current;
    const viewport = viewportRef.current;
    if (!anchor || !viewport) return;
    const ratio = zoom / anchor.oldZoom;
    viewport.scrollLeft = (anchor.left + anchor.x) * ratio - anchor.x;
    viewport.scrollTop = (anchor.top + anchor.y) * ratio - anchor.y;
    zoomAnchor.current = null;
  }, [zoom]);
  const { state, retry } = useVendorResource(
    `/api/v1/mny/spots?event_year=${year}`,
    spotsSchema,
  );
  const statistics = useVendorResource(
    vendorStatisticsPath(year),
    vendorStatsSchema,
  );
  const layout = useVendorResource(
    `/api/v1/mny/spots/layout?event_year=${year}`,
    layoutSchema,
  );
  const mapLoading =
    state.kind === "loading" ||
    layout.state.kind === "loading" ||
    imageStatus === "loading";
  const mapError =
    state.kind === "error" ||
    layout.state.kind === "error" ||
    imageStatus === "error";
  const savedLayout =
    layout.state.kind === "ready" && layout.state.data.event_year === year
      ? layout.state.data
      : null;
  const legacyPositions =
    (year === 2026 || year === 2027) &&
    (layout.state.kind === "error" || (savedLayout && !savedLayout.map))
      ? MAP_SPOT_LAYOUTS.map((spot) => ({
          id: `legacy:${spot.label}`,
          label: spot.label,
          left: spot.left,
          top: spot.top,
          width: spot.width,
          height: spot.height,
          rotation: spot.rotateDeg ?? 0,
        }))
      : [];
  const bounds = savedLayout?.map ?? {
    left: -141,
    top: -156,
    width: 2282,
    height: 1712,
  };
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const resize = new ResizeObserver(() => {
      setMapWidth(
        Math.max(
          viewport.clientWidth,
          (viewport.clientHeight * bounds.width) / bounds.height,
        ),
      );
    });
    resize.observe(viewport);
    return () => resize.disconnect();
  }, [bounds.width, bounds.height]);
  const inventory =
    state.kind === "ready" &&
    state.data.event_year === year &&
    state.data.inventory_available
      ? state.data.spots
      : [];
  const byId = new Map(inventory.map((spot) => [spot.id, spot]));
  const selectedSpot = selected?.startsWith("legacy:")
    ? inventory.find(
        (spot) => spot.label?.toLowerCase() === selected.slice(7).toLowerCase(),
      )
    : selected
      ? byId.get(selected)
      : undefined;
  const status = spotState(selectedSpot);
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const spots = spotsRef.current;
    if (mapLoading || !viewport || !spots || !mapWidth) return;
    const spotBounds = spots.getBoundingClientRect();
    if (!spotBounds.width || !spotBounds.height) return;
    const viewportBounds = viewport.getBoundingClientRect();
    viewport.scrollLeft +=
      spotBounds.left +
      spotBounds.width / 2 -
      (viewportBounds.left + viewportBounds.width / 2);
    viewport.scrollTop +=
      spotBounds.top +
      spotBounds.height / 2 -
      (viewportBounds.top + viewportBounds.height / 2);
  }, [mapLoading, mapWidth, year, resetCount]);
  return (
    <div className="list-page spot-page">
      <VendorStatistics
        year={year}
        state={statistics.state}
        retry={statistics.retry}
        navigate={({ year: next }) => {
          setYear(next);
          setSelected(null);
        }}
      />
      <div className="spot-map-grid">
        <section
          className="spot-panel"
          aria-label="Vendor spot map"
          aria-busy={mapLoading}
        >
          {mapLoading && (
            <span className="sr-only" role="status">
              Loading map and spot inventory…
            </span>
          )}
          <div className="spot-map-toolbar">
            <div className="spot-map-heading">
              <h3>Emma Prusch Park map</h3>
              {year === 2027 && (
                <a href="/vendor-map" target="_blank" rel="noreferrer">
                  Public map ↗
                </a>
              )}
              <PreviewCard.Root open={helpOpen} onOpenChange={setHelpOpen}>
                <PreviewCard.Trigger
                  render={<button type="button" />}
                  className="spot-help-trigger"
                  aria-label="Map controls"
                  delay={150}
                  onClick={() => setHelpOpen((open) => !open)}
                >
                  <Info size={15} aria-hidden="true" />
                </PreviewCard.Trigger>
                <PreviewCard.Portal>
                  <PreviewCard.Positioner
                    sideOffset={8}
                    align="start"
                    className="spot-help-positioner"
                  >
                    <PreviewCard.Popup className="spot-help-card">
                      <strong>Map controls</strong>
                      <p>Drag to move around the map.</p>
                      <div className="spot-help-shortcut">
                        <p>Zoom in</p>
                        <KbdGroup>
                          <Kbd>⇧</Kbd> + <Kbd>Scroll down</Kbd>
                        </KbdGroup>
                      </div>
                      <div className="spot-help-shortcut">
                        <p>Zoom out</p>
                        <KbdGroup>
                          <Kbd>⇧</Kbd> + <Kbd>Scroll up</Kbd>
                        </KbdGroup>
                      </div>
                      <p>Select a spot to see its details.</p>
                    </PreviewCard.Popup>
                  </PreviewCard.Positioner>
                </PreviewCard.Portal>
              </PreviewCard.Root>
            </div>
            <div className="spot-map-controls">
              <button
                type="button"
                className="button spot-reset"
                disabled={mapLoading}
                onClick={() => {
                  setZoom(INITIAL_ZOOM);
                  zoomAnchor.current = null;
                  setResetCount((count) => count + 1);
                }}
              >
                <RotateCcw size={13} /> Reset
              </button>
              <div className="spot-zoom-group">
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Zoom out"
                  disabled={mapLoading || zoom <= MIN_ZOOM}
                  onClick={() => setZoom((v) => Math.max(MIN_ZOOM, v - 0.25))}
                >
                  <Minus size={14} />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Zoom in"
                  disabled={mapLoading || zoom >= MAX_ZOOM}
                  onClick={() => setZoom((v) => Math.min(MAX_ZOOM, v + 0.25))}
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>
          </div>
          <div className="card spot-map-card">
            <div
              ref={viewportRef}
              className={`spot-map-viewport${mapLoading ? " is-loading" : ""}${mapError ? " has-error" : ""}`}
              tabIndex={mapLoading ? -1 : 0}
              onPointerDown={(event) => {
                if (
                  event.button !== 0 ||
                  (event.target as Element).closest('button, [role="button"]')
                )
                  return;
                const viewport = event.currentTarget;
                drag.current = {
                  x: event.clientX,
                  y: event.clientY,
                  left: viewport.scrollLeft,
                  top: viewport.scrollTop,
                };
                viewport.setPointerCapture(event.pointerId);
              }}
              onPointerMove={(event) => {
                if (!drag.current) return;
                event.currentTarget.scrollLeft =
                  drag.current.left - (event.clientX - drag.current.x);
                event.currentTarget.scrollTop =
                  drag.current.top - (event.clientY - drag.current.y);
              }}
              onPointerUp={() => {
                drag.current = null;
              }}
              onPointerCancel={() => {
                drag.current = null;
              }}
              aria-label="Scrollable park map"
            >
              {mapLoading && <Skeleton className="spot-map-skeleton" />}
              {mapError && !mapLoading && (
                <div className="spot-map-error" role="alert">
                  <p>Unable to load the map. Please try again.</p>
                  <button
                    className="button compact"
                    onClick={() => {
                      if (imageStatus === "error") window.location.reload();
                      if (state.kind === "error") retry();
                      if (layout.state.kind === "error") layout.retry();
                    }}
                  >
                    Try again
                  </button>
                </div>
              )}
              <svg
                className="spot-map"
                style={{ width: mapWidth ? `${mapWidth * zoom}px` : "100%" }}
                viewBox={`${bounds.left} ${bounds.top} ${bounds.width} ${bounds.height}`}
                role="group"
                aria-label="Select a vendor spot"
                aria-hidden={mapLoading}
              >
                <image
                  href={parkMap}
                  onLoad={() => setImageStatus("ready")}
                  onError={() => setImageStatus("error")}
                  x={bounds.left}
                  y={bounds.top}
                  width={bounds.width}
                  height={bounds.height}
                />
                {!savedLayout?.map && (year === 2026 || year === 2027) && (
                  <>
                    <circle
                      cx="1100"
                      cy="671"
                      r="144"
                      fill="black"
                      fillOpacity="0.3"
                    />
                    <text
                      x="1100"
                      y="678"
                      textAnchor="middle"
                      fill="white"
                      fontSize="22"
                      fontWeight="bold"
                    >
                      DANZA CIRCLE
                    </text>
                  </>
                )}
                <g ref={spotsRef}>
                  {(savedLayout?.map ? savedLayout.positions : legacyPositions)
                    .filter((spot) => spot.label !== null)
                    .map((spot) => {
                      const label = spot.label!;
                      const linkedSpot = spot.id.startsWith("legacy:")
                        ? inventory.find(
                            (item) =>
                              item.label?.toLowerCase() === label.toLowerCase(),
                          )
                        : byId.get(spot.id);
                      const current = spotState(linkedSpot);
                      return (
                        <g
                          key={spot.id}
                          className={`spot-marker ${current}${selected === spot.id ? " selected" : ""}`}
                          role="button"
                          tabIndex={mapLoading ? -1 : 0}
                          aria-label={`Spot ${label}, ${current}`}
                          aria-pressed={selected === spot.id}
                          transform={`translate(${spot.left} ${spot.top}) rotate(${spot.rotation})`}
                          onClick={() => setSelected(spot.id)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              setSelected(spot.id);
                            }
                          }}
                        >
                          <rect
                            width={spot.width}
                            height={spot.height}
                            rx="3"
                          />
                          <text
                            x={spot.width / 2}
                            y={spot.height / 2}
                            dominantBaseline="central"
                            textAnchor="middle"
                            fontSize={Math.min(spot.width, spot.height) * 0.4}
                          >
                            {label}
                          </text>
                        </g>
                      );
                    })}
                </g>
              </svg>
            </div>
            {selected !== null && (
              <section className="spot-details" aria-live="polite">
                <h3>Spot details</h3>
                {selected === null ? (
                  <p>Select a spot on the map to view its details.</p>
                ) : (
                  <>
                    <dl>
                      <div>
                        <dt>Spot</dt>
                        <dd>
                          {selectedSpot?.label ??
                            selected.replace(/^legacy:/, "")}
                        </dd>
                      </div>
                      <div>
                        <dt>Status</dt>
                        <dd className="spot-status">{status}</dd>
                      </div>
                      {selectedSpot && (
                        <>
                          <div>
                            {year === 2027 &&
                              /^\d+$/.test(selectedSpot.label ?? "") && (
                                <>
                                  <dt>Rear extension</dt>
                                  <dd>
                                    {selectedSpot.rear_extension_allowed ===
                                    undefined
                                      ? "Unverified"
                                      : selectedSpot.rear_extension_allowed
                                        ? "Allowed"
                                        : "Front only"}
                                  </dd>
                                </>
                              )}
                          </div>
                          <div>
                            <dt>Vendor</dt>
                            <dd>
                              {selectedSpot.vendors.length
                                ? selectedSpot.vendors
                                    .map(
                                      (vendor) =>
                                        vendor.business_name ||
                                        "Unnamed vendor",
                                    )
                                    .join(", ")
                                : "Not recorded"}
                            </dd>
                          </div>
                        </>
                      )}
                    </dl>
                    {!selectedSpot && (
                      <p>
                        No inventory record is available for this spot in {year}
                        .
                      </p>
                    )}
                  </>
                )}
              </section>
            )}
          </div>
        </section>
        <div className="spot-map-legend">
          <span>
            <i className="free" />
            Free
          </span>
          <span>
            <i className="assigned" />
            Assigned
          </span>
          <span>
            <i className="unavailable" />
            Unavailable
          </span>
          <span>
            <i className="unknown" />
            Unknown
          </span>
        </div>
        <section className="spot-panel" aria-label="Accepted vendor list">
          <AcceptedVendors key={year} year={year} navigate={navigateVendor} />
        </section>
      </div>
    </div>
  );
}
