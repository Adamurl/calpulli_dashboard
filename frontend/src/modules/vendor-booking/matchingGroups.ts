type Spot = {
  id: string;
  status: string;
  rear_extension_allowed?: boolean;
  next_spot_id?: string | null;
};

export function matchingGroups(spots: Spot[], width: number, depth: number) {
  const byId = new Map(spots.map((spot) => [spot.id, spot]));
  const groups: string[][] = [];
  for (const first of spots) {
    const group: string[] = [];
    let next: Spot | undefined = first;
    while (
      group.length < width / 10 &&
      next?.status === "available" &&
      (depth === 10 || next.rear_extension_allowed) &&
      !group.includes(next.id)
    ) {
      group.push(next.id);
      next = next.next_spot_id ? byId.get(next.next_spot_id) : undefined;
    }
    if (group.length === width / 10) groups.push(group);
  }
  return groups;
}
