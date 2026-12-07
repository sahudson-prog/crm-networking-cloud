import assert from "node:assert/strict";
import test from "node:test";
import { parseCsvContacts, readContactFile } from "../lib/contactFileImport.ts";
import { buildVCardPreviewChanges, importSelectedVCardContacts, parseVCardContacts, selectVCardContacts, MAX_VCARD_FILE_BYTES } from "../lib/vcardImport.ts";
import type { ContactRow } from "../lib/readModel.ts";

const file=(text:BlobPart,name="test.csv")=>new File([text],name);
test("Google: modern/legacy headers, value columns only, structured names and multiple channels",()=>{
 const a=parseCsvContacts('First Name,Middle Name,Last Name,Organization Name,Organization Title,E-mail 1 - Label,E-mail 1 - Value,Phone 1 - Value,Phone 2 - Value\nInés,A.,Díaz,QA,Gerente,Work,a@qa.example ::: B@qa.example,+56911111111,+56922222222').contacts[0];
 assert.deepEqual(a,{id:"csv-1",format:"csv",displayName:"Inés A. Díaz",company:"QA",role:"Gerente",emails:["a@qa.example","b@qa.example"],phones:["+56911111111","+56922222222"]});
 const b=parseCsvContacts("Name,Given Name,Family Name,Organization 1 - Name,Organization 1 - Title\nA. QA,Ana,QA,Org,CEO").contacts[0];
 assert.equal(b.displayName,"A. QA");assert.equal(b.company,"Org");assert.equal(b.role,"CEO");
});
test("Outlook ES/EN: address slots, business/mobile phones, honorific Title is not a job",()=>{
 const en=parseCsvContacts("First Name;Last Name;Title;Job Title;Company;E-mail Address;E-mail 2 Address;Business Phone;Mobile Phone\nAlex;QA;Dr.;Analyst;ACME;a@qa.example;b@qa.example;+56911111111;+56922222222").contacts[0];
 const es=parseCsvContacts("Nombre;Apellidos;Tratamiento;Cargo;Empresa;Dirección de correo electrónico;Dirección de correo electrónico 2;Teléfono del trabajo;Teléfono móvil\nAlex;QA;Dr.;Analyst;ACME;a@qa.example;b@qa.example;+56911111111;+56922222222").contacts[0];
 assert.deepEqual(en,es);assert.equal(en.emails.length,2);assert.equal(en.phones.length,2);
 assert.equal(parseCsvContacts("First Name,Title\nAlex,Dr.").contacts[0].role,"");
});
test("ES/EN, UTF-8 BOM, quoting, escaped quotes, multiline, tabs and ignored columns",async()=>{
 const body='\uFEFFNombre completo;Empresa;Cargo;Correo;Correo 2;Teléfono;Teléfono 2\r\nZoé;"Equipo; ""Sur""";"Línea 1\r\nLínea 2";a@qa.example;b@qa.example;+56911111111;+56922222222';
 const row=(await readContactFile(file(body))).contacts[0];
 assert.equal(row.displayName,"Zoé");assert.equal(row.company,'Equipo; "Sur"');assert.equal(row.role,"Línea 1\r\nLínea 2");
 assert.equal(row.emails.length,2);assert.equal(row.phones.length,2);
 const tab=parseCsvContacts("Display Name\tUnknown\tPhone\tEmail\nQA\tignore\t\t\n\t\t\t").contacts;
 assert.equal(tab.length,1);assert.deepEqual(tab[0].emails,[]);
});
test("CSV encodings: UTF-16 BOM, Windows-1252, reject damaged UTF-8 BOM or binary",async()=>{
 const s="Nombre;Empresa\nZoé;QA";
 assert.equal((await readContactFile(file(new Uint8Array(Buffer.from('\uFEFF'+s,'utf16le'))))).contacts[0].displayName,"Zoé");
 assert.equal((await readContactFile(file(new Uint8Array(Buffer.from(s,'latin1'))))).contacts[0].displayName,"Zoé");
 await assert.rejects(readContactFile(file(new Uint8Array([239,187,191,255]))),/leer/);
 await assert.rejects(readContactFile(file("Nombre;Cargo\nQ\u0000A;Analyst")),/leer/);
});
test("fail closed on unknown/ambiguous header, broken structure; count invalid rows, do not discard bad media silently",()=>{
 for(const s of ["X,Y\n1,2","Company,Email\nQA,a@qa.example","Nombre,Datos;Correo\nQA,AAA;BBB",'Nombre,Empresa\nQA,"incomplete',"Nombre,Empresa\nQA,A,B","Nombre;Correo\r\n"])
   assert.throws(()=>parseCsvContacts(s));
 const r=parseCsvContacts("Nombre,Company,Empresa,Email,Phone\nQA,ACME,ACME,,\n,ACME,,,\nB,A,B,,\nC,,,invalid,\nD,,,,ABC123");
 assert.equal(r.invalidCount,4);assert.equal(r.contacts.length,1);
});
test("2 MiB/1000 limits including invalid records; allowlist and read errors",async()=>{
 assert.equal(parseCsvContacts("Nombre\n"+"QA\n".repeat(1000)).contacts.length,1000);
 assert.throws(()=>parseCsvContacts("Nombre;Teléfono\n"+"QA;invalid\n".repeat(1001)),/1000/);
 await assert.rejects(readContactFile(file(new Uint8Array(MAX_VCARD_FILE_BYTES+1))),/2 MB/);
 const prefix="Nombre,Otra\nQA,";
 assert.equal((await readContactFile(file(prefix+"x".repeat(MAX_VCARD_FILE_BYTES-prefix.length)))).contacts.length,1);
 await assert.rejects(readContactFile(file("invalid","bad.vcf")),/vCard válida/);
 await assert.rejects(readContactFile(file("Nombre\nQA","x.xlsx")),/\.vcf o \.csv/);
 const f=file("Nombre\nQA");f.arrayBuffer=async()=>{throw Error("OS reason")};
 await assert.rejects(readContactFile(f),{message:"No pudimos leer el archivo."});
});
test("cross-format duplicate evidence and explicit selection retain actual writer provenance",async()=>{
 const vc="BEGIN:VCARD\nVERSION:3.0\nFN:VC QA\nEMAIL:A@qa.example\nEND:VCARD";
 const v=parseVCardContacts(vc).contacts[0],csv=parseCsvContacts("Nombre,Correo\nCSV QA,a@qa.example\nIgnore,other@qa.example").contacts;
 const existing=(email:string):ContactRow=>({id:"existing",display_name:"QA",company:"",role:"",networking_status:"Pendiente",networking_focus:true,is_headhunter:false,updated_at:"",is_active:true,contact_emails:[{email,domain:"qa.example"}],contact_phones:[]});
 for(const [contact,prior,label] of [[csv[0],v,"CSV"],[v,csv[0],"vCard"]] as const){
   const [preview]=buildVCardPreviewChanges([contact],[existing(prior.emails[0])]);
   assert.equal(preview.metadata?.vcardCategory,"possible_duplicate");assert.equal(preview.sourceLabel,label);
 }
 const saved:string[]=[];
 await importSelectedVCardContacts(selectVCardContacts([...csv,v],[v.id,csv[0].id]),async i=>{saved.push(i.source+":"+i.displayName);return {contactId:"test"}});
 assert.deepEqual(saved,["csv_import:CSV QA","vcard_import:VC QA"]);
 assert.equal((await readContactFile(file(vc,"format.csv"))).contacts[0].id,v.id);
});
