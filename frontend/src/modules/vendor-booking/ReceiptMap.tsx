import parkMap from "../vendors/map/park-map.jpg";

type Bounds = { left: number; top: number; width: number; height: number };
type Marker = Bounds & {
  rotateDeg?: number;
  item: { id: string; label: string | null };
};

export function ReceiptMap({
  bounds,
  markers,
  confirmedIds,
  label,
}: {
  bounds: Bounds;
  markers: Marker[];
  confirmedIds: Set<string>;
  label: string;
}) {
  const confirmed = markers.filter((spot) => confirmedIds.has(spot.item.id));
  if (!confirmed.length) return null;
  const left = Math.min(...confirmed.map((spot) => spot.left));
  const top = Math.min(...confirmed.map((spot) => spot.top));
  const right = Math.max(...confirmed.map((spot) => spot.left + spot.width));
  const bottom = Math.max(...confirmed.map((spot) => spot.top + spot.height));
  const width = Math.min(
    bounds.width,
    Math.max(bounds.width * 0.36, (right - left) * 1.4, (bottom - top) * 2),
  );
  const height = Math.min(
    bounds.height,
    Math.max(width * 0.56, (bottom - top) * 1.4),
  );
  const x = Math.max(
    bounds.left,
    Math.min((left + right - width) / 2, bounds.left + bounds.width - width),
  );
  const y = Math.max(
    bounds.top,
    Math.min((top + bottom - height) / 2, bounds.top + bounds.height - height),
  );

  return (
    <svg
      className="booking-receipt-map"
      role="img"
      aria-label={label}
      viewBox={`${x} ${y} ${width} ${height}`}
    >
      <image
        href={parkMap}
        x={bounds.left}
        y={bounds.top}
        width={bounds.width}
        height={bounds.height}
      />
      {markers.map((spot) => {
        const selected = confirmedIds.has(spot.item.id);
        const number = spot.item.label ?? spot.item.id;
        return (
          <g
            key={spot.item.id}
            transform={`translate(${spot.left} ${spot.top}) rotate(${spot.rotateDeg ?? 0})`}
          >
            <rect
              width={spot.width}
              height={spot.height}
              rx="2"
              fill={selected ? "#000" : "none"}
              stroke={selected ? "none" : "#fff"}
              strokeWidth={1.5}
            />
            {selected && (
              <text
                x={spot.width / 2}
                y={spot.height / 2}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={Math.min(
                  spot.height * 0.72,
                  (spot.width * 1.5) / number.length,
                )}
                fontWeight={700}
                fill="#fff"
              >
                {number}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
