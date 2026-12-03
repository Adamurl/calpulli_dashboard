import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ChevronDown,
  Check,
} from "lucide-react";
import type { ReactNode } from "react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuRadioItemIndicator,
} from "../ui/dropdown-menu";

export function TablePagination({
  index,
  size,
  total,
  loading,
  disabled,
  summary,
  onPageChange,
  onSizeChange,
}: {
  index: number;
  size: number;
  total: number;
  loading: boolean;
  disabled: boolean;
  summary: ReactNode;
  onPageChange: (index: number) => void;
  onSizeChange: (size: number) => void;
}) {
  const pageCount = Math.ceil(total / size);
  const atStart = loading || disabled || index === 0;
  const atEnd = loading || disabled || index + 1 >= pageCount;
  const controls = [
    { label: "First page", Icon: ChevronsLeft, page: 0, disabled: atStart },
    {
      label: "Previous page",
      Icon: ChevronLeft,
      page: index - 1,
      disabled: atStart,
    },
    {
      label: "Next page",
      Icon: ChevronRight,
      page: index + 1,
      disabled: atEnd,
    },
    {
      label: "Last page",
      Icon: ChevronsRight,
      page: pageCount - 1,
      disabled: atEnd,
    },
  ];

  return (
    <div className="data-pagination">
      <span>{summary}</span>
      <div className="page-size-control">
        <span>Rows per page</span>
        <DropdownMenu>
          <DropdownMenuTrigger
            className="page-size-trigger"
            aria-label="Rows per page"
            disabled={loading || disabled}
          >
            <span>{size}</span>
            <ChevronDown size={13} aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="top"
            align="end"
            aria-label="Rows per page"
          >
            <DropdownMenuRadioGroup
              value={String(size)}
              onValueChange={(value) => {
                const nextSize = [5, 10, 20, 25, 50].find(
                  (option) => String(option) === value,
                );
                if (nextSize !== undefined && nextSize !== size)
                  onSizeChange(nextSize);
              }}
            >
              {[5, 10, 20, 25, 50].map((option) => (
                <DropdownMenuRadioItem
                  key={option}
                  value={String(option)}
                  className="dropdown-menu-item"
                  closeOnClick
                >
                  {option}
                  <DropdownMenuRadioItemIndicator>
                    <Check size={13} aria-hidden="true" />
                  </DropdownMenuRadioItemIndicator>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <span role="status">
        {loading
          ? "Loading rows…"
          : `Page ${total ? index + 1 : 0} of ${pageCount}`}
      </span>
      <div className="page-buttons">
        {controls.map(({ label, Icon, page, disabled }) => (
          <button
            key={label}
            className="button compact"
            aria-label={label}
            disabled={disabled}
            onClick={() => onPageChange(page)}
          >
            <Icon size={15} aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
}
