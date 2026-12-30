import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { z } from "zod";
import { Download, Minus, Plus, RotateCcw } from "lucide-react";
import logo from "../../assets/CT_logo.png";
import park from "../vendors/map/park-map.jpg";
import {
  MAP_BACKGROUND_BOUNDS,
  MAP_SPOT_LAYOUTS,
} from "../vendors/map/spotLayout";
import "../vendors/map/spotAssignments.css";
import "./vendor-booking.css";
import "./public-map.css";

const box = z.object({
  left: z.number(),
  top: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
});
const numberLabel = z.string().regex(/^[1-9]\d*$/);
const inventorySchema = z.object({
  event_year: z.literal(2027),
  bounds: box.nullish(),
  spots: z.array(
    z.object({
      id: numberLabel,
      label: numberLabel,
      rear_extension_allowed: z.boolean(),
      position: box.extend({ rotation: z.number() }).nullish(),
    }),
  ),
});
type Inventory = z.infer<typeof inventorySchema>;
type Spot = Inventory["spots"][number];
type Translate = (english: string, spanish: string) => string;
const initialZoom = 1;

function markerState(spot: Spot) {
  return spot.rear_extension_allowed ? "extendable" : "restricted";
}

function markerPosition(spot: Spot, bounds: Inventory["bounds"]) {
  if (bounds) return spot.position;
  const local = MAP_SPOT_LAYOUTS.find(
    (candidate) => candidate.label === spot.label,
  );
  return local && { ...local, rotation: local.rotateDeg ?? 0 };
}

function referenceSpots(spots: Spot[]) {
  const values = new URLSearchParams(location.search).getAll("spots");
  if (values.length !== 1) return [];
  const labels = values[0].split(",", 4);
  if (labels.length > 3 || new Set(labels).size !== labels.length) return [];
  const matches = spots.filter((spot) => labels.includes(spot.label));
  return matches.length === labels.length ? matches : [];
}

function ExtensionNote({ t }: { t: Translate }) {
  return (
    <p>
      {t(
        "Any booth with a red outline - extending back is not an option.",
        "Los puestos con borde rojo no se pueden ampliar hacia atrás.",
      )}
    </p>
  );
}

function SpotLayout({ inventory, t }: { inventory: Inventory; t: Translate }) {
  const [zoom, setZoom] = useState(initialZoom);

  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const previousZoom = useRef(initialZoom);
  const references = referenceSpots(inventory.spots);
  const bounds = inventory.bounds ?? MAP_BACKGROUND_BOUNDS;
  const markers = [];
  const unmapped: Spot[] = [];
  for (const spot of inventory.spots) {
    const position = markerPosition(spot, inventory.bounds);
    if (position) markers.push({ ...position, spot });
    else unmapped.push(spot);
  }
  useLayoutEffect(() => {
    const frame = viewport.current;
    if (!frame) return;
    const scale = zoom / previousZoom.current;
    previousZoom.current = zoom;
    frame.scrollLeft =
      (frame.scrollLeft + frame.clientWidth / 2) * scale -
      frame.clientWidth / 2;
    frame.scrollTop =
      (frame.scrollTop + frame.clientHeight / 2) * scale -
      frame.clientHeight / 2;
  }, [zoom]);
  if (!inventory.spots.length)
    return (
      <p role="status">
        {t(
          "No spots have been published yet.",
          "Aún no se han publicado espacios.",
        )}
      </p>
    );
  const left = Math.min(...markers.map((m) => m.left)) - 32;
  const top = Math.min(...markers.map((m) => m.top)) - 32;
  const right = Math.max(...markers.map((m) => m.left + m.width)) + 32;
  const bottom = Math.max(...markers.map((m) => m.top + m.height)) + 32;
  const labels = {
    extendable: t("Rear extension allowed", "Se permite ampliar hacia atrás"),
    restricted: t("No rear extension", "Sin ampliación trasera"),
  };
  const describe = (spot: Spot) =>
    `${t("Spot", "Espacio")} ${spot.label}, ${labels[markerState(spot)]}`;
  return (
    <>
      {references.length > 0 && (
        <div className="public-reference" role="status">
          <strong>{t("2026 location", "Ubicación de 2026")}</strong>
          {references.map((spot) => (
            <div key={spot.id}>{describe(spot)}</div>
          ))}
          {t(
            "The blue outline marks your 2026 location.",
            "El borde azul indica tu ubicación de 2026.",
          )}
        </div>
      )}
      <div className="public-intro">
        <ExtensionNote t={t} />
        {markers.length > 0 && (
          <div className="spot-map-controls">
            <button
              className="button spot-reset"
              aria-label={t("Reset map", "Restablecer mapa")}
              onClick={() => setZoom(initialZoom)}
            >
              <RotateCcw size={16} />
              {t("Reset", "Restablecer")}
            </button>
            <div className="spot-zoom-group">
              <button
                className="icon-button"
                aria-label={t("Zoom out", "Alejar mapa")}
                disabled={zoom <= 1}
                onClick={() => setZoom(zoom - 0.25)}
              >
                <Minus size={18} />
              </button>
              <button
                className="icon-button"
                aria-label={t("Zoom in", "Acercar mapa")}
                disabled={zoom >= 4}
                onClick={() => setZoom(zoom + 0.25)}
              >
                <Plus size={18} />
              </button>
            </div>
          </div>
        )}
      </div>
      {markers.length > 0 && (
        <div
          className="public-viewport"
          ref={viewport}
          tabIndex={0}
          role="region"
          aria-label={t("Park map", "Mapa del parque")}
          onPointerDown={(event) => {
            if (event.pointerType !== "mouse" || event.button !== 0) return;
            const frame = event.currentTarget;
            frame.setPointerCapture(event.pointerId);
            drag.current = {
              x: frame.scrollLeft + event.clientX,
              y: frame.scrollTop + event.clientY,
            };
          }}
          onPointerMove={(event) => {
            if (drag.current)
              event.currentTarget.scrollTo(
                drag.current.x - event.clientX,
                drag.current.y - event.clientY,
              );
          }}
          onLostPointerCapture={() => {
            drag.current = null;
          }}
        >
          <svg
            role="img"
            aria-label={t(
              "Numbered vendor spots",
              "Espacios numerados para vendedores",
            )}
            viewBox={`${left} ${top} ${right - left} ${bottom - top}`}
            style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }}
          >
            <image
              href={park}
              x={bounds.left}
              y={bounds.top}
              width={bounds.width}
              height={bounds.height}
            />
            {markers
              .filter(({ spot }) => references.includes(spot))
              .map(({ spot, width, height, left, top, rotation }) => (
                <rect
                  key={spot.id}
                  className="public-reference-ring"
                  transform={`translate(${left} ${top}) rotate(${rotation})`}
                  x={-3.5}
                  y={-3.5}
                  width={width + 7}
                  height={height + 7}
                  rx={width * 0.3}
                />
              ))}
            {markers.map(({ spot, width, height, left, top, rotation }) => (
              <g
                key={spot.id}
                data-state={markerState(spot)}
                transform={`translate(${left} ${top}) rotate(${rotation})`}
              >
                <title>{describe(spot)}</title>
                <rect width={width} height={height} rx={width * 0.15} />
                <text
                  x={width / 2}
                  y={height / 2}
                  dominantBaseline="central"
                  textAnchor="middle"
                  fontWeight="700"
                  fontSize={Math.min(
                    height * 0.62,
                    (width * 1.44) / spot.label.length,
                  )}
                >
                  {spot.label}
                </text>
              </g>
            ))}
          </svg>
        </div>
      )}
      {unmapped.length > 0 && (
        <ul
          className="public-numbers"
          aria-label={t(
            "Spots without map positions",
            "Espacios sin ubicación en el mapa",
          )}
        >
          {unmapped.map((spot) => (
            <li
              key={spot.id}
              data-reference={references.includes(spot) || undefined}
              data-state={markerState(spot)}
              aria-label={describe(spot)}
              title={describe(spot)}
            >
              {spot.label}
            </li>
          ))}
        </ul>
      )}
      <div className="spot-map-legend">
        {Object.entries(labels).map(([key, label]) => (
          <span key={key}>
            <i data-state={key} aria-hidden="true" />
            {label}
          </span>
        ))}
      </div>
    </>
  );
}

export default function PublicMap() {
  const [spanish, setSpanish] = useState(
    new URLSearchParams(location.search).get("lang") === "es",
  );
  const t: Translate = (english, es) => (spanish ? es : english);
  const [inventory, setInventory] = useState<Inventory | "loading" | "error">(
    "loading",
  );
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/v1/mny/booking/public-map", {
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = inventorySchema.parse(await response.json());
        data.spots.sort((a, b) => Number(a.label) - Number(b.label));
        if (!controller.signal.aborted) setInventory(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setInventory("error");
      });
    return () => controller.abort();
  }, []);
  const title = t("Vendor spot map", "Mapa de espacios para vendedores");
  useEffect(() => {
    const previous = document.title;
    document.title = title + " · Mexica New Year 2027";
    return () => {
      document.title = previous;
    };
  }, [title]);
  return (
    <main lang={spanish ? "es" : "en"} className="booking-page public-map">
      <header className="booking-header">
        <div className="booking-brand">
          <img src={logo} alt="" />
          <span>Calpulli Tonalehqueh</span>
        </div>
        <button
          className="booking-language"
          onClick={() => setSpanish(!spanish)}
          lang={spanish ? "en" : "es"}
        >
          {t("Español", "English")}
        </button>
      </header>
      <div className="booking-surface">
        <div className="public-content">
          <div className="public-heading">
            <div>
              <div className="booking-eyebrow">
                {t("Mexica New Year 2027", "Año Nuevo Mexica 2027")}
              </div>
              <h1>{title}</h1>
            </div>
            <a className="public-guide" href="/vendor-guide-2027.pdf" download>
              <Download size={18} />
              {t("Vendor guide (PDF)", "Guía para vendedores (PDF)")}
            </a>
          </div>
          <section className="public-inventory">
            {(typeof inventory === "string" || !inventory.spots.length) && (
              <div className="public-intro">
                <ExtensionNote t={t} />
              </div>
            )}
            {inventory === "loading" ? (
              <p role="status">{t("Loading spots…", "Cargando espacios…")}</p>
            ) : inventory === "error" ? (
              <p role="alert">
                {t(
                  "We couldn’t load the map. Reload the page to try again.",
                  "No se pudo cargar el mapa. Recarga la página para volver a intentarlo.",
                )}
              </p>
            ) : (
              <SpotLayout inventory={inventory} t={t} />
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
