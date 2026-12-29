import { useState } from "react";
export type TableColumn<Id extends string> = { id: Id; label: string };
export function useTableColumns<
  Id extends string,
  Entry extends TableColumn<Id>,
>(
  initial: readonly Entry[],
  initiallyHidden: readonly NoInfer<Entry["id"]>[] = [],
) {
  const [ordered, setOrdered] = useState(() => [...initial]);
  const [hidden, setHidden] = useState<Id[]>(() => [...initiallyHidden]);
  const visible = ordered.filter((column) => !hidden.includes(column.id));
  function move(id: Id, to: number) {
    setOrdered((current) => {
      const from = current.findIndex((column) => column.id === id);
      if (from < 0 || to < 0 || to >= current.length || from === to)
        return current;
      const next = current.slice();
      const [column] = next.splice(from, 1);
      next.splice(to, 0, column);
      return next;
    });
  }
  function toggle(id: Id) {
    setHidden((current) => {
      if (current.includes(id)) return current.filter((entry) => entry !== id);
      if (current.length + 1 >= ordered.length) return current;
      return [...current, id];
    });
  }
  return { ordered, hidden, visible, move, toggle };
}
