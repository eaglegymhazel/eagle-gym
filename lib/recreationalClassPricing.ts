export const DISPLAY_CLASS_MONTHLY_PRICE = 51.65;
export const DISPLAY_CLASS_STRIPE_PRICE_ID = "price_1SD2bGJWV6yLYkEko1wFZ6qX";

// Stable identity keeps pricing independent of the editable class name.
const DISPLAY_CLASS_ID = "3725c430-9208-423e-bcaa-310c2cd01842";

type RecreationalClassIdentity = {
  id: string;
  name?: string | null;
  weekday?: string | number | null;
  startTime?: string | null;
  endTime?: string | null;
};

export function isDisplayClass(item: RecreationalClassIdentity): boolean {
  return item.id === DISPLAY_CLASS_ID;
}

export function hasMixedDisplayClassSelection(
  items: RecreationalClassIdentity[]
): boolean {
  const displayCount = items.filter(isDisplayClass).length;
  return displayCount > 0 && displayCount < items.length;
}
