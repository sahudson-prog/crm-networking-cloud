import { RefreshCw } from "lucide-react";

export function ManagerLink() {
  return <a href="#gestionar-citas" className="vcard-help-link calendar-manage-link" aria-haspopup="dialog"
    onClick={event=>{ event.preventDefault(); window.dispatchEvent(new Event("open-meeting-manager")); }}>Gestionar citas</a>;
}

// Only the visual shell is mounted: opening the popover must never start a sync.
export function SyncPreview() {
  return <header className="mm-preview-bar"><strong>Coffeecito</strong>
    <details className="activity-sync-control global-activity-sync-control"><summary className="button secondary" aria-label="Sincronización"><RefreshCw size={16} aria-hidden="true"/></summary>
      <section role="dialog" aria-label="Estado de sincronización" className="activity-sync-popover">
        <div className="activity-sync-popover-heading"><strong>Sincronización</strong></div>
        <div className="activity-sync-service-row"><strong>Calendario</strong><span>Al día</span></div>
        <ManagerLink/>
      </section>
    </details></header>;
}
