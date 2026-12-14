import { useState } from "react";
import { objectiveTypeLabel } from "../lib/cycleObjectiveActions";
import type { ObjectiveMetricRow } from "../lib/objectiveMetrics";
import { EmptyValue } from "./ui/EmptyValue";
import { isProductObjectiveType } from "../lib/readModel";
import { TableSortHeader } from "./ui/TableSortHeader";
import { sortPriorityRows, type PrioritySortKey, type SortSelection } from "../lib/planningTableSort";
import { StatusBadge } from "./StatusBadge";

export function ObjectiveMetricsTable({ rows, opportunityCounts, supplementalUnavailable = false }: {
  rows: ObjectiveMetricRow[]; opportunityCounts?: ReadonlyMap<string, number>; supplementalUnavailable?: boolean;
}) {
  const [showInactiveObjectives, setShowInactiveObjectives] = useState(false);
  const [sort, setSort] = useState<SortSelection<PrioritySortKey> | null>(null);
  const currentSort: SortSelection<PrioritySortKey> = sort ?? { key: "objectiveName", direction: "asc" };
  const supportedRows = rows.filter((row) => isProductObjectiveType(row.objectiveType));
  const filteredRows = showInactiveObjectives ? supportedRows : supportedRows.filter((row) => row.contactCount > 0 || row.coffeeCount > 0 || (opportunityCounts?.get(row.objectiveId) ?? 0) > 0);
  const visibleRows = sortPriorityRows(filteredRows, opportunityCounts, sort, supplementalUnavailable);
  function toggleSort(key: PrioritySortKey) {
    setSort({ key, direction: currentSort.key === key && currentSort.direction === "asc" ? "desc" : "asc" });
  }
  const header = (key: PrioritySortKey, label: string) => <TableSortHeader sortKey={key} label={label} current={currentSort} onSort={toggleSort} />;

  if (!supportedRows.length) {
    return <EmptyValue>sin prioridades para mostrar</EmptyValue>;
  }

  return (
    <>
      <label className="objective-metrics-toggle">
        <input
          checked={showInactiveObjectives}
          type="checkbox"
          onChange={(event) => setShowInactiveObjectives(event.target.checked)}
        />
        Mostrar prioridades sin actividad
      </label>
      {visibleRows.length ? (
        <div className="objective-metrics-wrap" tabIndex={0} role="region" aria-label="Indicadores por Prioridad">
          <table className="objective-metrics-table">
            <thead>
              <tr>
                {header("objectiveName", "Objetivo")}
                {header("objectiveType", "Tipo")}
                {opportunityCounts ? header("opportunities", "Oportunidades") : null}
                {header("contactCount", "Contactos")}
                {header("coffeeCount", "Cafes")}
                {header("lastInteractionAt", "Ultima actividad")}
                {header("networkingStatus", "Mayor estado")}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => (
                <tr key={row.objectiveId}>
                  <td>
                    <strong>{row.objectiveName}</strong>
                  </td>
                  <td>{objectiveTypeLabel(row.objectiveType)}</td>
                  {opportunityCounts ? <td>{opportunityCounts.get(row.objectiveId) ?? 0}</td> : null}
                  <td>
                    {row.contactCount}
                    {row.focusContactCount !== row.contactCount ? (
                      <span className="objective-metrics-muted"> · {row.focusContactCount} foco</span>
                    ) : null}
                  </td>
                  <td>{row.coffeeCount}</td>
                  <td>{supplementalUnavailable ? <EmptyValue>No disponible</EmptyValue> : formatLastActivity(row.daysSinceLastInteraction)}</td>
                  <td>{supplementalUnavailable ? <EmptyValue>No disponible</EmptyValue> : row.networkingStatus ? <StatusBadge status={row.networkingStatus} /> : <EmptyValue>sin estado</EmptyValue>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="objective-metrics-empty">
          <EmptyValue>sin prioridades con actividad para los filtros actuales</EmptyValue>
        </div>
      )}
    </>
  );
}

function formatLastActivity(days: number | null) {
  if (days === null) return <EmptyValue>sin actividad</EmptyValue>;
  if (days < 30) return `${days}d`;
  const months = Math.floor(days / 30);
  const remainingDays = days % 30;
  return remainingDays ? `${months}m ${remainingDays}d` : `${months}m`;
}
