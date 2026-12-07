import type { ContactRow } from "../../../lib/readModel";

export const sources = [
  { name: "Red profesional", provider: "Google" },
  { name: "Agenda de trabajo", provider: "Outlook" },
  { name: "Encuentros", provider: "Apple" },
  { name: "Networking.ics", provider: "Archivo" }
];

export function person(id: string, display_name: string, email: string, company: string, role = ""): ContactRow {
  return { id, display_name, company, role, is_active: true, networking_focus: true,
    networking_status: "Pendiente", is_headhunter: false, updated_at: "",
    contact_emails: email ? [{ email, domain: null }] : [] };
}

export const contacts = [
  person("paula", "Paula Rojas", "paula@red.example", "Estudio Norte"),
  person("andres", "Andrés Vidal", "andres@red.example", "Mercado Sur"),
  person("camila", "Camila Soto", "camila@red.example", "Alumni UC"),
  person("martin", "Martín Fuentes", "martin@red.example", "Nodo Diseño"),
  person("ines", "Inés Silva", "ines@red.example", "Red Circular")
];

export type Meeting = { key: string; title: string; start: Date; sources: number[]; series: boolean };
export type Line = { key: string; meeting: Meeting; name: string; email: string; contactId: string; omitted: boolean };
export const tabOf = (r: Line) => r.omitted ? "Omitidas" : r.contactId ? "Vinculadas" : "Pendientes";

// Keep upcoming and past examples useful whenever the local review is opened.
export function exampleLines(): Line[] {
  function event(key: string, title: string, days: number, hour: number, minute: number, source: number | number[], series = false): Meeting {
    const start = new Date(); start.setDate(start.getDate()+days); start.setHours(hour,minute,0,0);
    return {key, title, start, sources: Array.isArray(source) ? source : [source], series};
  }
  const team = event("team","Mesa de diseño",4,12,0,0,true);
  function guest(meeting: Meeting, name = "", email = "", contactId = "", omitted = false) {
    return { key: meeting.key + ":" + email, meeting, name, email, contactId, omitted };
  }
  return [
    guest(event("coffee","Café con Paula",1,10,30,[0,3]),"Paula Rojas","paula@red.example"),
    guest(event("market","Conversación sobre retail y colaboración entre los equipos de operaciones, distribución y desarrollo regional",2,9,0,3),"","coordinacion.operaciones.regionales@desarrollo-profesional.example"),
    guest(event("lunch","Almuerzo de networking",3,13,30,2),"Andrés Vidal","andres@red.example"),
    guest(team,"Camila Soto","camila@red.example","camila"),
    guest(team,"Inés Silva","ines@red.example"),
    guest(team,"Elisa Peña","elisa@red.example"),
    guest(event("outlook","Encuentro de la red",5,16,0,1)),
    guest(event("alumni","Café de exalumnos",-2,10,0,0),"Camila Soto","camila@red.example","camila"),
    guest(event("past","Conversación de seguimiento",-5,16,30,3),"Andrés Vidal","andres@red.example","andres"),
    guest(event("omit","Reunión interna",-1,9,30,1),"Inés Silva","ines@red.example","ines",true)
  ];
}
