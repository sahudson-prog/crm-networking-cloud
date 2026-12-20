"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Thermometer } from "lucide-react";
import type { ProductObjectiveType } from "../lib/readModel";
import type { ReadyTracking, TrackingSnapshot } from "../lib/trackingModel";
import { OBJECTIVE_TYPES, saveObjectiveCoffeeGoal } from "../lib/cycleObjectiveActions";
import { defaultCoffeeGoal, freshnessLabel, isCoffeeGoal, planningPriorities, type FreshnessBands } from "../lib/planningCoffeeGoals";
import { ImportTabs } from "./ImportTabs";
import { Button } from "./ui/Button";
import { EmptyValue } from "./ui/EmptyValue";
import { ProgressBar } from "./ui/ProgressBar";

const types = OBJECTIVE_TYPES.map(t => t.value);
const labels = Object.fromEntries(OBJECTIVE_TYPES.map(t => [t.value, t.label])) as Record<ProductObjectiveType, string>;
const dayFormat = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 1 });
type Draft = { id: string; version: string; value: string };
type Props = {
  snapshot: TrackingSnapshot;
  model: ReadyTracking;
  bands?: FreshnessBands;
  onSaved: (id: string, previous: string, goal: number, version: string) => void;
};

export function PlanningPriorityCards({ snapshot, model, bands, onSaved }: Props) {
  const id = useId();
  const cards = useMemo(() => planningPriorities(model, snapshot), [model, snapshot]);
  const [type, setType] = useState<ProductObjectiveType>("INDUSTRY");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);
  const triggers = useRef(new Map<string, HTMLButtonElement>());
  const restore = useRef<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const visible = cards.filter(row => row.objective_type === type);
  const editing = draft && visible.find(row => row.id === draft.id);
  const valid = draft && /^[1-9]\d{0,2}$/.test(draft.value) && isCoffeeGoal(Number(draft.value));

  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [type]);

  useLayoutEffect(() => {
    if (draft && !editing) setDraft(null);
    if (!draft && restore.current) {
      triggers.current.get(restore.current)?.focus();
      restore.current = null;
    }
  }, [draft, editing]);

  function close() {
    if (!draft) return;
    restore.current = draft.id;
    setDraft(null);
    setFailed(false);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || !valid || !editing || lock.current || !snapshot.cycle) return;
    if (!editing.coffee_goal_editable || editing.coffee_goal_version !== draft.version) {
      setFailed(true);
      return;
    }
    lock.current = true;
    setSaving(true);
    setFailed(false);
    try {
      const result = await saveObjectiveCoffeeGoal({ cycleId: snapshot.cycle.id,
        objectiveId: draft.id, expectedVersion: draft.version, goal: Number(draft.value) });
      onSaved(draft.id, draft.version, result.goal, result.version);
      close();
    } catch {
      setFailed(true);
      input.current?.focus();
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }

  return <div className="planning-goals">
    <div className="planning-goal-toolbar">
      <ImportTabs id={id} label="Prioridades" items={types} labels={labels} value={type} disabled={saving}
        onChange={next => { if (next !== type) { setType(next); setDraft(null); setFailed(false); } }} commonPanel />
    </div>
    <div ref={list} role="tabpanel" tabIndex={0} id={id + "-panel"} aria-labelledby={id + "-" + type} className="planning-goal-grid">
      {!visible.length && <EmptyValue>sin prioridades para mostrar</EmptyValue>}
      {visible.map(p => {
        const label = freshnessLabel(p.medianDays, bands);
        const unit = (p.goal ?? p.coffeeCount) === 1 ? "café" : "cafés";
        const coverage = p.goal ? p.coffeeCount + " de " + p.goal : p.coffeeCount + " " + unit;
        const titleId = id + "-" + p.id;
        const current = draft?.id === p.id ? draft : null;
        const count = <><strong>{coverage}</strong>{" "}<span className={p.goal ? "planning-count-units" : "meta"}>{p.goal ? unit : "Sin meta"}</span></>;
        return <article className="planning-goal" key={p.id} aria-labelledby={titleId}>
          <header><h3 id={titleId} title={p.objective_name}>{p.objective_name}</h3></header>
          <div className="planning-goal-value">
            <ProgressBar compact value={p.goal ? p.coffeeCount : 0} max={p.goal ?? 1} tone={p.coverage >= 1 ? "success" : "primary"} />
            <span className="planning-count">{p.coffee_goal_editable && !current ?
              <button type="button" className="planning-goal-number" title="Editar"
                aria-label={"Editar · " + p.objective_name + " · " + coverage + (p.goal ? " " + unit : " · Sin meta")}
                ref={button => { if (button) triggers.current.set(p.id, button); else triggers.current.delete(p.id); }}
                disabled={!!editing} onClick={() => setDraft({ id: p.id, version: p.coffee_goal_version!, value: String(p.goal ?? defaultCoffeeGoal[type]) })}>
                {count}
              </button> : <span>{count}</span>}
            </span>
          </div>
          {current ? <form className="planning-goal-edit" onSubmit={save} aria-busy={saving}
            onKeyDown={event => { if (event.key === "Escape" && !lock.current) { event.preventDefault(); close(); } }}>
            <label className="field"><input ref={input} autoFocus onFocus={event => event.target.select()} inputMode="numeric" required
              aria-label={"Meta · " + p.objective_name} pattern="[1-9][0-9]{0,2}" value={current.value}
              readOnly={saving} aria-invalid={Boolean(current.value && !valid)}
              onChange={event => { setDraft({ ...current, value: event.target.value }); setFailed(false); }} /></label>
            <Button type="submit" icon="check" square tone="primary" aria-label="Guardar" disabled={!valid || saving} />
            <Button icon="close" square aria-label="Cancelar" onClick={close} disabled={saving} />
            {failed && <span role="alert" className="danger-text">No pudimos guardar las prioridades. Inténtalo de nuevo</span>}
          </form> : null}
          <div className="planning-freshness">
            {!p.coffeeCount || p.medianDays == null ? <span className="planning-median">
              {p.coffeeCount === 0 ? "Coordina tu primer café" : "No hay fechas para calcular la última interacción"}
            </span> : <>
              <span className="planning-temperature" data-temperature={label}>
                <Thermometer aria-hidden size={17} />
                {label && <span className="planning-goal-badge">{label}</span>}
              </span>
              <span className="planning-median">
                La mitad lleva <strong>{dayFormat.format(p.medianDays)} {p.medianDays === 1 ? "día" : "días"} o más</strong> sin interacción
              </span>
            </>}
          </div>
        </article>;
      })}
    </div>
    <p className="meta">Barra: contactos con café sobre la meta del objetivo. Termómetro: esos mismos contactos, mediana de días desde su última interacción.</p>
  </div>;
}
