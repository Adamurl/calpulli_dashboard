import parkMap from "../vendors/map/park-map.jpg";

type Bounds = { left: number; top: number; width: number; height: number };
type Marker = Bounds & { rotateDeg?: number; item: { id: string } };

export function ReceiptMap({
  bounds,
  markers,
  label,
}: {
  bounds: Bounds;
  markers: Marker[];
  label: string;
}) {
  const left = Math.min(...markers.map((spot) => spot.left));
  const top = Math.min(...markers.map((spot) => spot.top));
  const right = Math.max(...markers.map((spot) => spot.left + spot.width));
  const bottom = Math.max(...markers.map((spot) => spot.top + spot.height));
  const width = Math.min(
    bounds.width,
    Math.max(bounds.width / 2, (right - left) * 1.4, (bottom - top) * 2),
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
      {markers.map((spot) => (
        <rect
          key={spot.item.id}
          transform={`translate(${spot.left} ${spot.top}) rotate(${spot.rotateDeg ?? 0})`}
          width={spot.width}
          height={spot.height}
          rx="2"
          fill="#ffde47"
          stroke="#171717"
          strokeWidth="2"
        />
      ))}
      {top - y > width * 0.1 && (
        <g
          transform={`translate(${(left + right) / 2} ${top - width * 0.006}) scale(${width / 540})`}
        >
          <path
            d="M0 0C-4 -7 -17 -17 -17 -27a17 17 0 1 1 34 0C17 -17 4 -7 0 0Z"
            fill="#171717"
            stroke="white"
            strokeWidth="2"
          />
          <circle cy="-27" r="7" fill="#ffde47" />
        </g>
      )}
    </svg>
  );
}
