const OPTIONAL_INTERACTION_LIFECYCLE_COLUMNS = new Set(["is_deleted", "prevent_reimport"]);

export function isMissingInteractionLifecycleColumn(error: unknown) {
  if (!isObject(error)) return false;
  const code = typeof error.code === "string" ? error.code : "";
  const message = typeof error.message === "string" ? error.message.toLowerCase() : "";
  return (code === "42703" || code === "PGRST204")
    && Array.from(OPTIONAL_INTERACTION_LIFECYCLE_COLUMNS).some((column) => message.includes(column));
}

export function legacyInteractionColumns(columns: string[]) {
  return columns.filter((column) => !OPTIONAL_INTERACTION_LIFECYCLE_COLUMNS.has(column));
}

// One exact, first-page compatibility fallback. Never mix projections across
// already loaded pages, and never mask a permission or a different column error.
export function compatibleInteractionLifecycleRead<T extends { error: unknown }, Args extends unknown[]>(
  columns: string[], read: (projection: string[], ...page: Args) => Promise<T>, onLegacy?: (error: unknown) => void
) {
  let projection = columns;
  let first = true;
  return async (...page: Args): Promise<T> => {
    const mayFallback = first;
    first = false;
    const result = await read(projection, ...page);
    if (!mayFallback || !isMissingInteractionLifecycleColumn(result.error)) return result;
    const fallback = legacyInteractionColumns(projection);
    if (fallback.length === projection.length) return result;
    projection = fallback;
    onLegacy?.(result.error);
    return read(projection, ...page);
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
