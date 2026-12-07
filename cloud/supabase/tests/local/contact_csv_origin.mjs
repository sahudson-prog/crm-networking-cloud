import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readContactFile} from '../../../web/lib/contactFileImport.ts';
import {importSelectedVCardContacts} from '../../../web/lib/vcardImport.ts';

// The caller owns a temporary, network-isolated Postgres with the repository migrations.
export async function testCsvOrigin({sql,request}) {
  const owner=randomUUID(),contact=randomUUID(),invocation=randomUUID();
  sql(`insert into public.app_access_allowlist(email_normalized) values('${owner}@example.invalid');
    insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
    values('${owner}','authenticated','authenticated','${owner}@example.invalid',now(),'{}','{}',now(),now());
    update public.user_access_profiles set account_status='active',beta_access_status='approved' where user_id='${owner}';
    select public.set_r2b_rollout_gate('test_only','${owner}');`);
  const token=sql(`select public.current_networking_context_r2b('${owner}')`);
  const file=new File(['Nombre;Correo\r\nPersona QA;persona@qa.example'], 'contacto.csv');
  const {contacts}=await readContactFile(file);
  const result=await importSelectedVCardContacts(contacts,async input=>{
    const json=JSON.stringify(input).replaceAll("'","''");
    request(owner,`insert into public.action_invocations(id,user_id,action_name,actor_type,status,object_type,input_json,requires_confirmation,confirmed_at)
      values('${invocation}','${owner}','contact.create','user','confirmed','contact','${json}'::jsonb,false,now());
      insert into public.contacts(id,user_id,display_name,networking_status,networking_focus,networking_write_context)
      values('${contact}','${owner}','Persona QA','Pendiente',true,'${token}');
      update public.action_invocations set status='executed',object_id='${contact}',output_json=jsonb_build_object('contact_id','${contact}'::uuid),executed_at=now() where id='${invocation}';`);
    return {contactId:contact};
  });
  assert.deepEqual(result,{importedCount:1,failedCount:0});
  assert.equal(request(owner,`select i.input_json->>'source' from public.action_invocations i join public.contacts c on c.id=i.object_id and c.user_id=i.user_id where i.id='${invocation}' and i.status='executed';`),'csv_import');
  console.log('PASS: CSV origin read back from executed contact.create, same owner/contact, real PostgreSQL contract, authenticated role.');
}
