"use client";

import { useId, useState } from "react";
import { calendarProviders, type CalendarProvider } from "../lib/calendarLinkFormat";
import { ImportTabs } from "./ImportTabs";

export const guides = {
  Google: {
    name: "Google Calendar", url: "https://calendar.google.com/",
    file: ["En un computador, abre Configuración → Importar y exportar.", "Pulsa Exportar, descomprime el ZIP y elige el archivo .ics de tu calendario."],
    shared: ["En un computador, abre Otros calendarios → Añadir → Crear un calendario. Dale un nombre y créalo.", "En Configuración, selecciona ese calendario y abre Integrar calendario. Copia la dirección secreta en formato iCal, no la pública.", "Al agendar una cita de networking, elige ese calendario antes de guardar."],
    privacy: "Tu calendario sigue siendo privado. Este enlace secreto es como una llave: Coffeecito lo usa solo para leer tus citas y no lo compartimos con nadie.",
    error: "No pudimos leer ese enlace. Revisa que sea la dirección secreta en formato iCal y vuelve a intentarlo."
  },
  Outlook: {
    name: "Outlook", url: "https://outlook.live.com/calendar/",
    file: ["En Outlook clásico para Windows, selecciona el calendario y abre Archivo → Guardar calendario. En Más opciones, elige fechas y detalles y guarda el .ics.", "En Outlook.com o Hotmail, abre Configuración → Calendario → Calendarios compartidos. Publica solo tu calendario de networking con permiso para ver todos los detalles.", "Descarga el archivo desde el enlace ICS. Mientras esté publicado, cualquiera con el enlace podrá leerlo. Si solo querías el archivo, anula la publicación."],
    shared: ["En Calendario de Outlook.com, elige Agregar calendario → Crear calendario en blanco. Dale un nombre y guárdalo.", "En Configuración → Calendario → Calendarios compartidos, busca Publicar un calendario. Selecciona el nuevo calendario y el permiso para ver todos los detalles.", "Pulsa Publicar y copia el enlace ICS, no el HTML.", "Al crear una cita de networking, selecciónalo en el campo Calendario."],
    privacy: "Cualquier persona que tenga este enlace puede consultar los detalles publicados. Comparte únicamente tu calendario de networking.",
    error: "No pudimos leer ese enlace. Revisa que sea el enlace ICS del calendario publicado y vuelve a intentarlo."
  },
  Apple: {
    name: "Apple Calendar", url: "https://www.icloud.com/calendar/",
    file: ["En Calendario en tu Mac, selecciona el calendario y elige Archivo → Exportar → Exportar. Guarda el archivo .ics.", "En iCloud.com, abre las opciones para compartir solo el calendario de networking, activa Calendario público y copia el enlace.", "Sigue la guía de descarga de Apple para guardar el .ics. Cualquiera con el enlace puede leerlo mientras sea público; desactiva Calendario público al terminar."],
    shared: ["En iCloud.com, abre Calendario y crea un calendario desde la barra lateral. En sus opciones para compartir, activa Calendario público y copia el enlace.", "En iPhone, abre Calendario → Calendarios → Agregar calendario. Elige iCloud como cuenta, nómbralo y guarda. Toca el botón de información del calendario, activa Calendario público y usa Compartir enlace.", "Pega el enlace tal como lo entrega Apple. Cuando agendes una cita, selecciona el calendario dedicado antes de guardar."],
    privacy: "Para conectar tu calendario debes activar Calendario público. Cualquier persona que tenga el enlace podrá consultarlo. Comparte únicamente tu calendario de networking.",
    error: "No pudimos leer ese enlace. Revisa que sea el enlace del calendario público de iCloud y vuelve a intentarlo."
  }
};

export function CalendarSteps({ provider, method }: { provider: CalendarProvider; method: "file" | "shared" }) {
  const guide = guides[provider];
  return <><ol>{guide[method].map(step => <li key={step}>{step}</li>)}</ol>
    {provider === "Apple" && method === "file" && <p><a href="https://support.apple.com/es-es/108306" target="_blank" rel="noopener noreferrer">Guía de descarga desde iCloud.com</a></p>}
    <a href={guide.url} target="_blank" rel="noopener noreferrer">Abrir calendario de {provider}</a></>;
}

export function FileCalendarHelp() {
  const id = useId();
  const [provider, select] = useState<CalendarProvider>("Google");
  return <details className="contact-import-help calendar-import-help">
    <summary>¿Cómo exporto mi calendario?</summary>
    <ImportTabs id={id} label="Plataforma del calendario" items={calendarProviders} value={provider} onChange={select} commonPanel />
    <section role="tabpanel" tabIndex={0} id={`${id}-panel`} aria-labelledby={`${id}-${provider}`}>
      <CalendarSteps provider={provider} method="file" />
    </section>
  </details>;
}
