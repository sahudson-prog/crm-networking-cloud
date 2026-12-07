import { parse } from "csv-parse/browser/esm/sync";
import { isValidEmail, normalizeEmail } from "./emailValidation.ts";
import { isValidPhone } from "./phoneValidation.ts";
import { MAX_VCARD_CONTACTS, MAX_VCARD_FILE_BYTES, parseVCardContacts, type VCardImportContact } from "./vcardImport.ts";

export const contactFileAccept = ".vcf,.csv,text/vcard,text/x-vcard,text/csv";
const invalidHeader = "No reconocimos los encabezados del CSV. Revisa el archivo.";
const invalidCsv = "No pudimos leer el archivo. Revisa las comillas, las columnas y el separador del CSV.";
const overLimit = "El archivo supera el límite de " + MAX_VCARD_CONTACTS + " contactos.";

type Field = "full" | "given" | "middle" | "family" | "company" | "role" | "email" | "phone";
function identify(header: string): Field | null {
  const h = header.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim()
    .replace(/e-mail/g, "email").replace(/[-_:]+/g, " ").replace(/\s+/g, " ");
  if (/^(nombre completo|nombre para mostrar|full name|display name|name)$/.test(h)) return "full";
  if (/^(nombre|nombres|nombre de pila|primer nombre|first name|given name)$/.test(h)) return "given";
  if (/^(segundo nombre|middle name|additional name)$/.test(h)) return "middle";
  if (/^(apellidos?|last name|family name|surname)$/.test(h)) return "family";
  if (/^(empresa|company|company name|organisation|organization|organizacion|nombre de la organizacion|(?:organizacion|organization)(?: 1)? (?:name|nombre))$/.test(h)) return "company";
  if (/^(cargo|puesto|puesto de trabajo|job title|role|(?:organization|organizacion)(?: 1)? (?:title|titulo|cargo))$/.test(h)) return "role";
  const email = "(?:emails?|correos?(?: electronicos?)?)";
  if (new RegExp("^(?:(?:work|home|business|personal) )?"+email+"(?: \\d+)?(?: (?:address|value|valor|personal|laboral|del trabajo))?(?: \\d+)?$").test(h)
    || /^direccion (?:de )?correo electronico(?: \d+)?$/.test(h)) return "email";
  if (/^(?:(?:business|home|mobile|work|other|primary|cell)(?: \d+)? )?(?:phone(?: number)?|telephone|telefonos?|celular|movil)(?: \d+)?(?: (?:value|valor|movil|principal|personal|laboral|del trabajo|de trabajo|particular|de casa))?(?: \d+)?$/.test(h)) return "phone";
  return null;
}

function detectHeader(text: string) {
  const candidates = [",", ";", "\t"].flatMap(delimiter => {
    try {
      const [header]: string[][] = parse(text, { delimiter, to: 1, skip_empty_lines: true, trim: true });
      const fields = header.map(identify);
      return [{ delimiter, header, fields, score: fields.filter(Boolean).length }];
    } catch { return []; }
  }).sort((a,b) => b.score-a.score);
  const best = candidates.find(c => c.fields.some(f => f === "full" || f === "given" || f === "family"));
  if (!best || candidates.some(c => c.score >= best.score && JSON.stringify(c.header) !== JSON.stringify(best.header))) throw Error(invalidHeader);
  return best;
}

function rowContact(fields: (Field|null)[], row: string[], index: number): VCardImportContact | null {
  const values = (field: Field) => row.filter((_, i) => fields[i] === field).map(value => value.trim()).filter(Boolean);
  const one = (field: Field) => [...new Set(values(field))];
  const [full,given,middle,family,company,role] = (["full","given","middle","family","company","role"] as const).map(one);
  if ([full,given,middle,family,company,role].some(v => v.length > 1)) return null;
  const displayName = full[0] || [given[0],middle[0],family[0]].filter(Boolean).join(" ");
  const channels = (field: "email"|"phone") => values(field).flatMap(v => v.split(/:::|[;|,\r\n]/)).map(v => v.trim()).filter(Boolean);
  const emails = [...new Set(channels("email").map(normalizeEmail))], phones = [...new Set(channels("phone"))];
  if (!displayName || !emails.every(isValidEmail) || !phones.every(isValidPhone)) return null;
  return {id:"csv-"+index,format:"csv",displayName,company:company[0] || "",role:role[0] || "",emails,phones};
}

export function parseCsvContacts(source: string) {
  const text = source.replace(/^\uFEFF/,"");
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(text)) throw Error(invalidCsv);
  const {delimiter,fields} = detectHeader(text);
  const contacts: VCardImportContact[] = [];
  let count=0, invalidCount=0;
  try {
    parse(text, { delimiter, trim:true, skip_empty_lines:true, on_record(row: string[], info) {
      if (info.records === 1 || row.every(v => !v.trim())) return null;
      if (++count > MAX_VCARD_CONTACTS) throw Error(overLimit);
      const contact = rowContact(fields,row,count);
      if (contact) contacts.push(contact); else invalidCount++;
      return null;
    }});
  } catch (error) { throw Error(error instanceof Error && error.message === overLimit ? overLimit : invalidCsv); }
  if (!contacts.length) throw Error("No encontramos contactos válidos en el archivo.");
  return {contacts,invalidCount};
}

function decodeCsv(bytes: Uint8Array) {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  try { return new TextDecoder(encoding,{fatal:true}).decode(bytes); }
  catch {
    if (encoding !== "utf-8" || (bytes[0]===0xef && bytes[1]===0xbb && bytes[2]===0xbf)) throw Error(invalidCsv);
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export async function readContactFile(file: File) {
  const ext=file.name.split(".").pop()?.toLowerCase();
  if (!/\.(vcf|csv)$/i.test(file.name)) throw Error("Selecciona un archivo con extensión .vcf o .csv.");
  if (file.size > MAX_VCARD_FILE_BYTES) throw Error("El archivo supera el límite de 2 MB.");
  let bytes: ArrayBuffer;
  try { bytes=await file.arrayBuffer(); } catch { throw Error("No pudimos leer el archivo."); }
  const text=ext==="vcf" ? new TextDecoder().decode(bytes) : decodeCsv(new Uint8Array(bytes));
  if (/^\s*BEGIN:VCARD[ \t]*(?:\r|\n|$)/i.test(text)) return parseVCardContacts(text);
  try { return parseCsvContacts(text); }
  catch (error) {
    // A legacy vCard may have a preamble. Keep its own validation and errors.
    if (ext==="vcf" && error instanceof Error && error.message===invalidHeader) return parseVCardContacts(text);
    throw error;
  }
}
