"use client";

import { useEffect, useRef, useState } from "react";
import { dismissInteraction, saveInteractionFromEditor } from "../lib/interactionActions";
import {lifecycleEnabled,lifecycleAvailable} from "../lib/calendarSourceLifecycle";
import {manualRequest} from "../lib/sharedCalendarClient";
import {notifyNetworkingDataChanged} from "../lib/networkingDataRevision";
import { cleanContactCompany, cleanContactRole, interactionLabel, joinCompact } from "../lib/format";
import { Icon, type IconName } from "./ui/Icon";
import { InteractionWhenPicker } from "./InteractionWhenPicker";
import type { ContactRow, InteractionRow } from "../lib/readModel";
import { Button } from "./ui/Button";

type InteractionEditorDialogProps = {
  contact: Pick<ContactRow, "id" | "display_name"> & Partial<Pick<ContactRow, "company" | "role">>;
  lastInteractionAt?: string | null;
  interaction?: InteractionRow | null; coffeePreset?: boolean;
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
  { value: "internal", label: "Interno / nota" },
  { value: "unknown", label: "Sin definir" }
];

const NEW_INTERACTION_ICONS: Record<InteractionRow["interaction_type"], IconName> = {
  message: "chat", call: "phone", manual: "plus", email: "mail", calendar: "calendar"
};
const NEW_INTERACTION_ORDER = ["message", "call", "manual", "email", "calendar"] as const;

export function InteractionEditorDialog({ contact, lastInteractionAt, interaction, coffeePreset=false, open, onClose, onSaved }: InteractionEditorDialogProps) {
  const [interactionType, setInteractionType] = useState<InteractionRow["interaction_type"]>("message");
  const [direction, setDirection] = useState<NonNullable<InteractionRow["direction"]>>("unknown");
  const [occurredAt, setOccurredAt] = useState("");
  const [useNow, setUseNow] = useState(!interaction);
  const [dateText, setDateText] = useState("");
  const [dateTouched, setDateTouched] = useState(false);
  const dateInput = useRef<HTMLInputElement>(null);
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
    if (!open) return;
    setInteractionType(interaction?.interaction_type || (coffeePreset?"calendar":"message"));
    setDirection((interaction?.direction as NonNullable<InteractionRow["direction"]>) || "unknown");
    const localTimestamp = formatDateTimeLocal(interaction?.occurred_at) || formatDateTimeLocal(new Date().toISOString());
    setOccurredAt(localTimestamp);
    setUseNow(!interaction);
    setDateText(displayCivilDate(localTimestamp.slice(0, 10)));
    setDateTouched(false);
    setSubject(interaction?.subject || (coffeePreset?"Café con "+contact.display_name:""));
    setNotes(interaction?.user_notes_raw || "");
    setPreventReimport(Boolean(interaction?.metadata?.prevent_reimport));
    setConfirmingDelete(false);
    setDeleting(false);
    setMessage("");
  }, [interaction, open, coffeePreset, contact.display_name]);

  useEffect(() => {
    if (!open || interaction || !useNow) return;
    const refresh = () => setOccurredAt(formatDateTimeLocal(new Date().toISOString()).slice(0, 16));
    refresh();
    const timer = window.setInterval(refresh, 1000);
    return () => window.clearInterval(timer);
  }, [open, interaction, useNow]);

  const title = interaction ? "Editar interacción" : "Registrar interacción";
  const contactRole = cleanContactRole(contact.role), contactCompany = cleanContactCompany(contact.company);
  const contactContext = joinCompact([
    contact.display_name,
    contactRole && contactCompany ? contactRole + " en " + contactCompany : contactRole || contactCompany,
    relativeInteraction(lastInteractionAt)
  ], "");
  const validDate = parseCivilDate(dateText);
  const canSave = Boolean(occurredAt && (!interaction || validDate)) && !saving && !deleting;

  if (!open) return null;

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setMessage("");
    try {
      await saveInteractionFromEditor({
        interactionId: interaction?.id,
        contactId: contact.id,
        interactionType,
        direction,
        occurredAt: !interaction && useNow ? new Date().toISOString()
          : interaction?.occurred_at && occurredAt === formatDateTimeLocal(interaction.occurred_at) ? interaction.occurred_at : occurredAt,
        subject,
        userNotesRaw: notes,
        source: interaction ? "contact_profile_edit" : "contact_profile_create"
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
      <section className={`modal-card interaction-editor-dialog${interaction ? "" : " interaction-create-dialog"}`} role="dialog" aria-modal="true" aria-labelledby="interaction-editor-title">
        <header className="modal-head">
          <div>
            <h2 id="interaction-editor-title">{title}</h2>
            <p>{interaction ? interactionLabel(interaction.interaction_type, interaction.direction) : contactContext}</p>
          </div>
          <Button icon="close" square aria-label="Cerrar editor de interaccion" onClick={onClose} />
        </header>

        <div className="interaction-editor-body">
          {!interaction ? <>
            <div className="interaction-create-choice-row">
              <div role="group" aria-labelledby="interaction-type-label">
                <span id="interaction-type-label" className="interaction-field-label">Tipo</span>
                <div className="interaction-type-pills">
                  {NEW_INTERACTION_ORDER.map(value => <Button key={value} className={`interaction-choice-pill ${value}`}
                    aria-pressed={interactionType === value} disabled={saving} onClick={() => setInteractionType(value)}>
                    <Icon name={NEW_INTERACTION_ICONS[value]} />
                    {INTERACTION_TYPES.find(type => type.value === value)?.label}
                  </Button>)}
                </div>
              </div>
              <div role="group" aria-labelledby="interaction-direction-label">
                <span id="interaction-direction-label" className="interaction-field-label">Sentido <small>opcional</small></span>
                <div className="interaction-direction-pills">
                  {[DIRECTIONS[1], DIRECTIONS[0]].map(({ value, label }) => <Button key={value} className="interaction-choice-pill"
                    aria-pressed={direction === value} disabled={saving}
                    onClick={() => setDirection(previous => previous === value ? "unknown" : value)}>
                    <Icon name={value === "inbound" ? "arrowLeft" : "arrowRight"} />{label}
                  </Button>)}
                </div>
              </div>
            </div>
            <div>
              <span id="interaction-when-label" className="interaction-field-label">Cuándo</span>
              <div className="interaction-create-when">
                <InteractionWhenPicker value={occurredAt} disabled={saving || !occurredAt}
                  onChange={value => { setUseNow(false); setOccurredAt(value); }} />
                <Button className="interaction-choice-pill" aria-pressed={useNow} disabled={saving} onClick={() => {
                  setOccurredAt(formatDateTimeLocal(new Date().toISOString()));
                  setUseNow(true);
                }}>Ahora</Button>
              </div>
            </div>
          </> : <>
          <div className="field-row">
            <label className="field">
              <span>Tipo</span>
              <select
                value={interactionType}
                onChange={(event) => {
                  const nextType = event.target.value as InteractionRow["interaction_type"];
                  setInteractionType(nextType);
                  if (!interaction) setDirection("unknown");
                }}
              >
                {INTERACTION_TYPES.map((type) => (
                  <option key={type.value} value={type.value}>
                    {type.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Sentido</span>
              <select value={direction} onChange={(event) => setDirection(event.target.value as NonNullable<InteractionRow["direction"]>)}>
                {DIRECTIONS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="interaction-when">
            <div className="field">
              <span id="interaction-date-label">Fecha</span>
              <div className="interaction-date-shortcuts">
                {[{ label: "Hoy", days: 0 }, { label: "Ayer", days: 1 }].map(({ label, days }) => <Button key={label} onClick={() => {
                  const day = new Date(); day.setDate(day.getDate() - days);
                  const date = formatDateTimeLocal(day.toISOString()).slice(0, 10);
                  setDateText(displayCivilDate(date));
                  setDateTouched(false);
                  setOccurredAt(`${date}T${occurredAt.slice(11) || formatDateTimeLocal(new Date().toISOString()).slice(11)}`);
                }}>{label}</Button>)}
                <Button onClick={() => dateInput.current?.focus()}>Otra fecha</Button>
              </div>
              <input ref={dateInput} aria-labelledby="interaction-date-label" type="text" inputMode="numeric" placeholder="dd/mm/aaaa" maxLength={10} value={dateText}
                aria-invalid={dateTouched && !validDate} aria-describedby={dateTouched && !validDate ? "interaction-date-error" : undefined}
                onBlur={() => setDateTouched(true)} onChange={(event) => {
                setDateText(event.target.value);
                const date = parseCivilDate(event.target.value);
                if (date) setOccurredAt(`${date}T${occurredAt.slice(11)}`);
              }} />
              {dateTouched && !validDate ? <small id="interaction-date-error" className="danger-text">Ingresa una fecha válida en formato dd/mm/aaaa.</small> : null}
            </div>
            <div className="interaction-time-fields">
              <label className="field"><span>Hora</span><select aria-label="Hora" value={occurredAt.slice(11, 13)} onChange={event => setOccurredAt(`${occurredAt.slice(0, 11)}${event.target.value}${occurredAt.slice(13)}`)}>
                {Array.from({ length: 24 }, (_, n) => String(n).padStart(2, "0")).map(hour => <option key={hour} value={hour}>{hour}</option>)}
              </select></label>
              <span aria-hidden="true">:</span>
              <label className="field"><span>Minutos</span><select aria-label="Minutos" value={occurredAt.slice(14, 16)} onChange={event => setOccurredAt(`${occurredAt.slice(0, 14)}${event.target.value}${occurredAt.slice(16)}`)}>
                {Array.from({ length: 60 }, (_, n) => String(n).padStart(2, "0")).map(minute => <option key={minute} value={minute}>{minute}</option>)}
              </select></label>
            </div>
          </div>
          </>}
            <label className="field">
              <span>Título</span>
              <input value={subject} onChange={(event) => setSubject(event.target.value)} placeholder={interaction ? "Resumen breve" : "Café con Alex en Falabella"} />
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
          {interaction && unknown && readFailed && <Button onClick={()=>setRetry(n=>n+1)}>Reintentar lectura</Button>}
          {interaction && !unknown && (!synced || !!scope?.lines.length) ? (
            <Button disabled={saving || deleting || (!!synced && confirmingDelete && !line)} onClick={remove} tone="danger">
              {synced?"Omitir cita":deleting ? "Eliminando..." : confirmingDelete ? "Eliminar de la app" : "Eliminar"}
            </Button>
          ) : null}
          {confirmingDelete ? (
            <Button disabled={deleting} onClick={() => setConfirmingDelete(false)}>
              {synced?"Cancelar":"Cancelar eliminacion"}
            </Button>
          ) : (
            <>
              <Button disabled={saving || deleting} onClick={onClose}>Cancelar</Button>
              <Button disabled={!canSave} onClick={save} tone="primary">
                {saving ? "Guardando..." : interaction ? "Guardar cambios" : "Registrar interacción"}
              </Button>
            </>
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

function displayCivilDate(value: string) {
  return value.split("-").reverse().join("/");
}

function parseCivilDate(value: string) {
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(value)) return "";
  const iso = value.split("/").reverse().join("-");
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : "";
}
