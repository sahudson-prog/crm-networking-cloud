"use client";

import { useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Button } from "./ui/Button";
import { Icon } from "./ui/Icon";

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];
const WEEK = ["L", "M", "M", "J", "V", "S", "D"];
const HOURS = Array.from({ length: 24 }, (_, i) => pad(i));
const MINUTES = Array.from({ length: 60 }, (_, i) => pad(i));

function pad(n: number) { return String(n).padStart(2, "0"); }

export function formatInteractionWhen(value: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(value);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}, ${m[4]}` : "";
}

export function InteractionWhenPicker({ value, onChange, disabled }: {
  value: string; onChange: (value: string) => void; disabled: boolean;
}) {
  const [month, setMonth] = useState(() => monthOf(value));
  const year = month.getFullYear(), monthIndex = month.getMonth();
  const offset = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
  const monthLength = new Date(year, monthIndex + 1, 0).getDate();
  const date = value.slice(0, 10);
  const clock = value.slice(11, 16);
  const formatted = formatInteractionWhen(value);
  const monthLabel = new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric" }).format(month);

  return <div className="interaction-when-control">
    <Popover.Root onOpenChange={open => { if (open) setMonth(monthOf(value)); }}>
      <Popover.Trigger asChild>
        <button type="button" className="interaction-when-display interaction-when-desktop" disabled={disabled} aria-labelledby="interaction-when-label interaction-when-value">
          <span id="interaction-when-value">{formatted}</span><Icon name="calendar" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="interaction-calendar" aria-labelledby="interaction-when-label" align="start" sideOffset={6} collisionPadding={10}>
          <div className="interaction-calendar-head">
            <Button icon="arrowLeft" square aria-label="Mes anterior" disabled={year === 1 && monthIndex === 0} onClick={() => setMonth(moveMonth(month, -1))} />
            <strong aria-live="polite">{monthLabel}</strong>
            <Button icon="arrowRight" square aria-label="Mes siguiente" disabled={year === 9999 && monthIndex === 11} onClick={() => setMonth(moveMonth(month, 1))} />
          </div>
          <div className="interaction-calendar-days">
            {WEEK.map((letter, index) => <span key={index} aria-hidden="true">{letter}</span>)}
            {Array.from({ length: offset }, (_, i) => <span aria-hidden="true" key={`space-${i}`} />)}
            {Array.from({ length: monthLength }, (_, i) => {
              const day = `${String(year).padStart(4, "0")}-${pad(monthIndex + 1)}-${pad(i + 1)}`;
              return <button type="button" key={day} aria-label={`${i + 1} ${monthLabel}`} aria-pressed={day === date}
                onClick={() => onChange(`${day}T${clock}`)}>{i + 1}</button>;
            })}
          </div>
          <div className="interaction-calendar-time">
            <label>Hora<select aria-label="Hora" value={clock.slice(0, 2)} onChange={e => onChange(`${date}T${e.target.value}:${clock.slice(3)}`)}>
              {HOURS.map(hour => <option key={hour}>{hour}</option>)}
            </select></label>
            <label>Minutos<select aria-label="Minutos" value={clock.slice(3)} onChange={e => onChange(`${date}T${clock.slice(0, 2)}:${e.target.value}`)}>
              {MINUTES.map(minute => <option key={minute}>{minute}</option>)}
            </select></label>
            <Popover.Close asChild><Button>Cerrar</Button></Popover.Close>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
    <label className="interaction-when-display interaction-when-mobile">
      <span aria-hidden="true">{formatted}</span><Icon name="calendar" />
      <input aria-labelledby="interaction-when-label" type="datetime-local" step={60} disabled={disabled}
        defaultValue={value.slice(0, 16)}
        onFocus={event => { event.currentTarget.value = value.slice(0, 16); }}
        onClick={event => {
          // iOS opens the native control on tap; Chromium also exposes showPicker.
          try { event.currentTarget.showPicker?.(); } catch { /* Keep the browser's default picker. */ }
        }}
        onChange={event => {
          if (event.target.value) onChange(event.target.value);
          else event.target.value = value.slice(0, 16);
        }}
        onBlur={event => { event.currentTarget.value = value.slice(0, 16); }}
      />
    </label>
  </div>;
}

function monthOf(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return new Date();
  date.setDate(1);
  return date;
}

function moveMonth(date: Date, delta: number) {
  const next = new Date(date);
  next.setDate(1);
  next.setMonth(next.getMonth() + delta);
  return next;
}
