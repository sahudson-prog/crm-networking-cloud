"use client";

import { useEffect, useRef, useState } from "react";
import { dismissInteraction, saveInteractionFromEditor } from "../lib/interactionActions";
import {lifecycleEnabled,lifecycleAvailable} from "../lib/calendarSourceLifecycle";
import {manualRequest} from "../lib/sharedCalendarClient";
import {notifyNetworkingDataChanged} from "../lib/networkingDataRevision";
import { cleanContactCompany, cleanContactRole, joinCompact } from "../lib/format";
import { Icon, type IconName } from "./ui/Icon";
import { InteractionWhenPicker } from "./InteractionWhenPicker";
import type { ContactRow, InteractionRow } from "../lib/readModel";
import { Button } from "./ui/Button";

type InteractionEditorDialogProps = {
  contact: Pick<ContactRow, "id" | "display_name"> & Partial<Pick<ContactRow, "company" | "role">>;
  lastInteractionAt?: string | null;
  interaction?: InteractionRow | null; coffeePreset?: boolean; coffeeDay?: string | null;
  thanksType?: "email" | "message";
  reconnectType?: "email" | "message";
  reconnectAfter?: number;
  thankYou?: { episodeId: string; coffeeAt: string };
  focusOnOpen?: boolean;
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
};

const INTERACTION_TYPES: Array<{ value: InteractionRow["interaction_type"]; label: string }> = [
  { value: "email", label: "Correo" },
  { value: "calendar", label: "Cita" },
  { value: "call", label: "Llamada" },
  { value: "message", label: "Mensaje" },
  { value: "manual", label: "Nota manual" }
];

const DIRECTIONS: Array<{ value: NonNullable<InteractionRow["direction"]>; label: string }> = [
  { value: "outbound", label: "Saliente" },
  { value: "inbound", label: "Entrante" },
  { value: "internal", label: "Interno / nota" }
];

const INTERACTION_ICONS: Record<InteractionRow["interaction_type"], IconName> = {
  message: "chat", call: "phone", manual: "plus", email: "mail", calendar: "calendar"
};
const INTERACTION_ORDER = ["message", "call", "manual", "email", "calendar"] as const;

export function InteractionEditorDialog({ contact, lastInteractionAt, interaction, coffeePreset=false, coffeeDay, thanksType, reconnectType, reconnectAfter, thankYou, focusOnOpen = false, open, onClose, onSaved }: InteractionEditorDialogProps) {
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (open && focusOnOpen) closeButton.current?.focus(); }, [open, focusOnOpen]);
  const [interactionType, setInteractionType] = useState<InteractionRow["interaction_type"]>("message");
  const [direction, setDirection] = useState<NonNullable<InteractionRow["direction"]>>("unknown");
  const [occurredAt, setOccurredAt] = useState("");
  const modeKey = interaction?.id ?? "new";
  const [nowFor, setNowFor] = useState<string | null>(null);
  const useNow = nowFor === modeKey;
  const [subject, setSubject] = useState("");
  const [notes, setNotes] = useState("");
  const [preventReimport, setPreventReimport] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [message, setMessage] = useState("");

  type GuestChoice={event:string;guest:string;label:string;revision:number;evidence:string;contacts:number};
  const [scope,setScope]=useState<{key:string;synced:boolean;lines:GuestChoice[]}|null>(null);
  const [guest,setGuest]=useState(""),[retry,setRetry]=useState(0),[readFailed,setReadFailed]=useState(false);
  const scopeKey=interaction?.id+":"+contact.id;
  useEffect(()=>{
    if(!lifecycleEnabled||!open||!interaction?.id)return;
    let active=true;setScope(null);setReadFailed(false);setGuest("");
    const interactionId=interaction.id;
    lifecycleAvailable().then(enabled=>enabled?manualRequest({operation:"profile_lines",interaction:interactionId,contact:contact.id}):{synced:false,lines:[]}).then(r=>{
      if(typeof r.synced!=="boolean"||!Array.isArray(r.lines))throw Error();
      if(active){setScope({...r,key:scopeKey});if(r.lines.length===1)setGuest("0");}
    }).catch(()=>{if(active)setReadFailed(true);});
    return ()=>{active=false;};
  },[contact.id,interaction?.id,open,scopeKey,retry]);
  const unknown=lifecycleEnabled&&scope?.key!==scopeKey;
  const synced=lifecycleEnabled&&!unknown&&scope?.synced;
  const line=synced && guest!==""?scope?.lines[Number(guest)]:null;

  useEffect(() => {
    if (!open) { setNowFor(null); return; }
    setInteractionType(interaction?.interaction_type || (coffeePreset ? "calendar" : thanksType ?? reconnectType ?? "message"));
    setDirection((interaction?.direction as NonNullable<InteractionRow["direction"]>) || (thanksType || reconnectType ? "outbound" : "unknown"));
    const localTimestamp = formatDateTimeLocal(interaction?.occurred_at) || formatDateTimeLocal(new Date().toISOString());
    setOccurredAt(coffeeDay !== undefined && !interaction ? (coffeeDay ?? "") + "T" : localTimestamp);
    setNowFor(interaction || coffeeDay !== undefined ? null : modeKey);
    setSubject(interaction?.subject || (coffeePreset ? "Café con " + contact.display_name : thanksType ? "Agradecimiento por el café" : reconnectType ? "Retomar la conversación" : ""));
    setNotes(interaction?.user_notes_raw || "");
    setPreventReimport(Boolean(interaction?.metadata?.prevent_reimport));
    setConfirmingDelete(false);
    setDeleting(false);
    setMessage("");
  }, [interaction, open, coffeePreset, coffeeDay, thanksType, reconnectType, contact.display_name, modeKey]);

  useEffect(() => {
    if (!open || !useNow) return;
    const refresh = () => setOccurredAt(formatDateTimeLocal(new Date().toISOString()).slice(0, 16));
    refresh();
    const timer = window.setInterval(refresh, 1000);
    return () => window.clearInterval(timer);
  }, [open, interaction, useNow]);

  const title = interaction ? "Editar interacción" : coffeeDay !== undefined ? "Registrar cita" : "Registrar interacción";
  const contactRole = cleanContactRole(contact.role), contactCompany = cleanContactCompany(contact.company);
  const contactContext = joinCompact([
    contact.display_name,
    contactRole && contactCompany ? contactRole + " en " + contactCompany : contactRole || contactCompany,
    relativeInteraction(lastInteractionAt)
  ], "");
  const [coffeeDate = "", coffeeTime = ""] = occurredAt.split("T");
  const canSave = Boolean(occurredAt) && (coffeeDay === undefined || Boolean(coffeeDate && coffeeTime)) && !saving && !deleting;

  if (!open) return null;

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setMessage("");
    try {
      const now = new Date();
      const when = useNow ? now.toISOString()
        : interaction?.occurred_at && occurredAt === formatDateTimeLocal(interaction.occurred_at) ? interaction.occurred_at : occurredAt;
      if (reconnectAfter !== undefined && (direction !== "outbound" || !["email", "message", "call"].includes(interactionType)
        || !(Date.parse(when) > reconnectAfter && Date.parse(when) <= now.getTime()))) {
        throw new Error("Registra un correo, mensaje o llamada saliente que ya ocurrió para retomar el contacto.");
      }
      await saveInteractionFromEditor({
        interactionId: interaction?.id,
        contactId: contact.id,
        interactionType,
        direction,
        occurredAt: when,
        subject,
        userNotesRaw: notes,
        source: thankYou ? "coach_register_thank_you" : interaction ? "contact_profile_edit" : "contact_profile_create",
        ...(thankYou && { thankYou })
      });
      onSaved?.();
      onClose();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No pude guardar la interaccion.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!interaction?.id || saving || deleting || unknown) return;
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }

    setDeleting(true);
    setMessage("");
    try {
      if(synced){
        if(!line)return;
        const r=await manualRequest({operation:"manager_edit",intent:"toggle",contact:null,event:line.event,guest:line.guest,revision:line.revision,evidence:line.evidence});
        if(r?.revision!==line.revision+1)throw Error("unconfirmed");
        notifyNetworkingDataChanged();
      }else await dismissInteraction(interaction.id, {
        source: "interaction_editor",
        preventReimport
      });
      onSaved?.();
      onClose();
    } catch (error) {
      if(synced){
        // A missing receipt does not mean the toggle rolled back. Reload before another decision.
        setConfirmingDelete(false);setScope(null);setGuest("");setRetry(n=>n+1);
        notifyNetworkingDataChanged();
        setMessage("No pudimos confirmar la omisión. Revisa el estado actualizado antes de volver a intentarlo.");
      }else setMessage(error instanceof Error ? error.message : "No pude eliminar la interaccion.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="modal-card interaction-editor-dialog interaction-form-dialog" role="dialog" aria-modal="true" aria-labelledby="interaction-editor-title">
        <header className="modal-head">
          <div>
            <h2 id="interaction-editor-title">{title}</h2>
            <p>{contactContext}</p>
          </div>
          <Button ref={closeButton} icon="close" square aria-label="Cerrar editor de interaccion" onClick={onClose} />
        </header>

        <div className="interaction-editor-body">
          {coffeeDay !== undefined && <p className="meta">La cita se registra solo en Coffeecito. No se enviará una invitación.</p>}
          {thanksType && <p className="meta">Guarda el agradecimiento para recordar cuándo retomaste la conversación y evitar que el Coach vuelva a sugerirlo.</p>}
          <div className="interaction-create-choice-row">
            <div role="group" aria-labelledby="interaction-type-label">
              <span id="interaction-type-label" className="interaction-field-label">Tipo</span>
              <div className="interaction-type-pills">
                {INTERACTION_ORDER.map(value => <Button key={value} className={`interaction-choice-pill ${value}`}
                  aria-pressed={interactionType === value} disabled={saving} onClick={() => setInteractionType(value)}>
                  <Icon name={INTERACTION_ICONS[value]} />
                  {INTERACTION_TYPES.find(type => type.value === value)?.label}
                </Button>)}
              </div>
            </div>
            <div role="group" aria-labelledby="interaction-direction-label">
              <span id="interaction-direction-label" className="interaction-field-label">Sentido <small>opcional</small></span>
              <div className="interaction-direction-pills">
                {(interaction ? [DIRECTIONS[1], DIRECTIONS[0], DIRECTIONS[2]] : [DIRECTIONS[1], DIRECTIONS[0]]).map(({ value, label }) => <Button key={value} className="interaction-choice-pill"
                  aria-pressed={direction === value} disabled={saving}
                  onClick={() => setDirection(previous => previous === value ? "unknown" : value)}>
                  {label}
                </Button>)}
              </div>
            </div>
          </div>
          {coffeeDay !== undefined && !interaction ? <div className="interaction-create-when">
            <label className="field"><span>Fecha</span><input type="date" value={coffeeDate} disabled={saving}
              onChange={event => setOccurredAt(event.target.value + "T" + coffeeTime)}/></label>
            <label className="field"><span>Hora</span><input type="time" value={coffeeTime} disabled={saving}
              onChange={event => setOccurredAt(coffeeDate + "T" + event.target.value)}/></label>
          </div> : <div>
            <span id="interaction-when-label" className="interaction-field-label">Cuándo</span>
            <div className="interaction-create-when">
              <InteractionWhenPicker value={occurredAt} disabled={saving || !occurredAt}
                onChange={value => {
                  setNowFor(null);
                  // Minute-level input preserves the stored seconds of an existing interaction.
                  setOccurredAt(value + (interaction && !useNow ? occurredAt.slice(16) : ""));
                }} />
              <Button className="interaction-choice-pill" aria-pressed={useNow} disabled={saving} onClick={() => {
                setOccurredAt(formatDateTimeLocal(new Date().toISOString()));
                setNowFor(modeKey);
              }}>Ahora</Button>
            </div>
          </div>}
          <label className="field">
            <span>Título</span>
            <input value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Café con Alex en Falabella" />
          </label>

          <label className="field">
            <span>Notas de la interacción</span>
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="¿Qué conversaron? Agrega los detalles que quieras recordar."
              rows={5}
            />
          </label>

          {synced && confirmingDelete && <div>
            <p>Esta cita dejará de aparecer en el historial del contacto. Podrás recuperarla desde Gestionar citas</p>
            {scope!.lines.length>1 && <label className="field"><span>Invitado</span><select value={guest} onChange={e=>setGuest(e.target.value)}>
              <option value="">Selecciona el invitado</option>{scope!.lines.map((l,i)=><option key={l.event+l.guest} value={i}>{l.label}</option>)}</select></label>}
            {line && line.contacts>1 && <small>Esta participación está vinculada a {line.contacts} contactos. Se omitirá para todos ellos.</small>}
          </div>}
          {interaction && confirmingDelete && !synced ? (
            <label className="interaction-delete-option">
              <input
                checked={preventReimport}
                onChange={(event) => setPreventReimport(event.target.checked)}
                type="checkbox"
              />
              <span>
                <strong>Esta interaccion puede volver a aparecer si sigue existiendo en el origen.</strong>
                <small>Marca esta opcion para eliminarla y evitar que se vuelva a importar en una sincronizacion futura.</small>
              </span>
            </label>
          ) : null}
        </div>

        {message ? <div className="modal-message danger-text">{message}</div> : null}

        <footer className="modal-actions">
          {interaction && <div className="interaction-existing-actions">
          {interaction && unknown && readFailed && <Button onClick={()=>setRetry(n=>n+1)}>Reintentar lectura</Button>}
          {interaction && !unknown && (!synced || !!scope?.lines.length) ? (
            <Button disabled={saving || deleting || (!!synced && confirmingDelete && !line)} onClick={remove} tone="danger">
              {synced?"Omitir cita":deleting ? "Eliminando..." : confirmingDelete ? "Eliminar de la app" : "Eliminar"}
            </Button>
          ) : null}
          </div>}
          {confirmingDelete ? (
            <Button disabled={deleting} onClick={() => setConfirmingDelete(false)}>
              {synced?"Cancelar":"Cancelar eliminacion"}
            </Button>
          ) : (
            <div className="interaction-save-actions">
              <Button disabled={saving || deleting} onClick={onClose}>Cancelar</Button>
              <Button disabled={!canSave} onClick={save} tone="primary">
                {saving ? "Guardando..." : interaction ? "Guardar cambios" : thankYou ? "Registrar agradecimiento" : reconnectType ? "Registrar contacto" : "Registrar interacción"}
              </Button>
            </div>
          )}
        </footer>
      </section>
    </div>
  );
}

function relativeInteraction(value: string | null | undefined) {
  const instant = value ? Date.parse(value) : NaN;
  const elapsed = Date.now() - instant;
  if (!Number.isFinite(elapsed) || elapsed < 0) return "";
  const minutes = Math.floor(elapsed / 60_000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const relative = new Intl.RelativeTimeFormat("es-CL");
  return "última interacción " + (days ? relative.format(-days, "day")
    : hours ? relative.format(-hours, "hour") : relative.format(-minutes, "minute"));
}

function formatDateTimeLocal(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, -1);
}
