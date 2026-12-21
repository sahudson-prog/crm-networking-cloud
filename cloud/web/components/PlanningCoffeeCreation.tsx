"use client";

import * as Popover from "@radix-ui/react-popover";
import { ExternalLink } from "lucide-react";
import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import type { ContactRow } from "../lib/readModel";
import { connectedCalendars, lifecycleEnabled, listSources } from "../lib/calendarSourceLifecycle";
import { planningCoffeeDraft } from "../lib/planningWeek";
import { InteractionEditorDialog } from "./InteractionEditorDialog";
import { ImportDialogFrame } from "./ImportDialogFrame";
import { Button } from "./ui/Button";
import { ContactSearchSelect } from "./ui/ContactSearchSelect";

type Intent = { contact?: ContactRow; day?: string };
type Creation = (intent: Intent, trigger: HTMLButtonElement) => void;
const CreationContext = createContext<Creation | null>(null);

export function PlanningCoffeeCreation({ contacts, onSaved, children }: {
  contacts: ContactRow[] | null; onSaved: () => void; children: ReactNode;
}) {
  const [request, setRequest] = useState<Intent | null>(null);
  const [chosen, setChosen] = useState("");
  const origin = useRef<HTMLButtonElement | null>(null);
  function open(intent: Intent, trigger: HTMLButtonElement) {
    origin.current = trigger;
    setChosen("");
    setRequest(intent);
  }
  function close() {
    setRequest(null);
    const trigger = origin.current;
    origin.current = null;
    requestAnimationFrame(() => { if (trigger?.isConnected) trigger.focus(); });
  }
  const people = contacts?.filter(contact => contact.is_active) ?? [];
  const current = request?.contact ?? people.find(contact => contact.id === chosen);
  return <CreationContext.Provider value={open}>
    {children}
    {request && !current && <ImportDialogFrame title="Citar café" compact onClose={close}>
      {people.length ? <div className="field">
        <span>Selecciona un contacto</span>
        <ContactSearchSelect contacts={people} value={chosen} onChange={setChosen}
          emptyOption={null} placeholder="Buscar contacto para la cita" focusOnOpen />
      </div> : <p>{contacts ? "No tienes contactos activos para vincular a la cita." : "No pudimos leer los contactos. Intenta de nuevo."}</p>}
      <div className="modal-actions"><Button onClick={close}>Cancelar</Button></div>
    </ImportDialogFrame>}
    {request && current && <InteractionEditorDialog contact={current} coffeePreset coffeeDay={request.day ?? null}
      open focusOnOpen onClose={close} onSaved={onSaved}/>}
  </CreationContext.Provider>;
}

export function PlanningCoffeeAction({ day, contact, className, dateDescription }: Intent & {
  className: string; dateDescription?: string;
}) {
  const launch = useContext(CreationContext);
  const [open, setOpen] = useState(false);
  const [route, setRoute] = useState<"reading" | "local" | "google" | "other" | "unknown">("reading");
  const trigger = useRef<HTMLButtonElement | null>(null);
  const generation = useRef(0);
  const handoff = useRef(false);
  function update(next: boolean) {
    setOpen(next);
    const token = ++generation.current;
    if (!next) return;
    setRoute(lifecycleEnabled ? "reading" : "local");
    if (!lifecycleEnabled) return;
    void listSources().then(inventory => {
      if (generation.current !== token) return;
      const sources = connectedCalendars(inventory).filter(source => !source.paused);
      setRoute(sources.some(source => source.provider.toLowerCase() === "google") ? "google" : sources.length ? "other" : "local");
    }, () => {
      if (generation.current === token) setRoute("unknown");
    });
  }
  const label = contact ? "Citar café con " + contact.display_name : "Citar café" + (dateDescription ? " para " + dateDescription : "");
  return <Popover.Root open={open} onOpenChange={update}>
    <Popover.Trigger asChild>
      <button ref={trigger} className={className} type="button" disabled={!launch} aria-label={label} data-planning-date={day}>
        {contact ? "Citar" : "Citar café"}
      </button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content className="planning-write-menu" aria-label="Dónde citar el café" align="end" sideOffset={6} collisionPadding={12}
        onCloseAutoFocus={event => { if (handoff.current) { event.preventDefault(); handoff.current = false; } }}>
        {route === "reading" && <p role="status">Comprobando tu calendario compartido.</p>}
        {route === "unknown" && <p>No pudimos verificar tu calendario. Cierra e intenta de nuevo.</p>}
        {route === "other" && <p>Crea la cita en tu calendario compartido. Aparecerá al sincronizarlo.</p>}
        {route === "google" && <>
          <a target="_blank" rel="noreferrer" href={planningCoffeeDraft({ day, contactName: contact?.display_name })}>
            Citar <ExternalLink size={16} aria-hidden="true" />
          </a>
          <p>Elige tu calendario compartido en Google Calendar.</p>
        </>}
        {route === "local" && <Button onClick={() => {
          if (!trigger.current) return;
          handoff.current = true;
          update(false);
          launch?.({ day, contact }, trigger.current);
        }}>Registrar</Button>}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}
