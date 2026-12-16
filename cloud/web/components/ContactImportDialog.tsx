"use client";

import { useEffect, useId, useRef, useState } from "react";
import { FileUp } from "lucide-react";
import { availableContactPicker, type Picker } from "../lib/contactPicker";
import { ImportResult, type ImportReceipt } from "./ImportResult";
import { ImportDialogFrame } from "./ImportDialogFrame";
import { ImportTabs } from "./ImportTabs";
import { VCardImportPanel } from "./VCardImportPanel";
import { VCardHelp } from "./VCardHelp";
import { Button } from "./ui/Button";

type ImportOptions = { contactsDestination?: boolean; onImported?: () => void; onClosed?: () => void };

// Probe capabilities only. Never open a partial dialog or let a stalled probe block files.
export function ContactImportButton({ label = "Importar contactos", ...options }: ImportOptions & { label?: string }) {
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [picker, setPicker] = useState<Picker | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let pending = true;
    function finish(value: Picker | null) {
      if (!pending) return;
      pending = false;
      clearTimeout(timeout);
      setPicker(value);
    }
    const timeout = setTimeout(() => finish(null), 1000);
    void availableContactPicker().then(finish, () => finish(null));
    return () => { pending = false; clearTimeout(timeout); };
  }, []);

  return <>
    <Button ref={trigger} aria-haspopup="dialog" aria-busy={open && picker === undefined} onClick={() => setOpen(true)}>
      <FileUp aria-hidden="true" size={16} />{label}
    </Button>
    {open && picker !== undefined && <ContactImportDialog {...options} picker={picker} onClose={() => {
      setOpen(false);
      trigger.current?.focus();
      options.onClosed?.();
    }} />}
  </>;
}

function ContactImportDialog({ picker, onClose, contactsDestination, onImported }: ImportOptions & { picker: Picker | null; onClose: () => void }) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<ImportReceipt | null>(null);
  const [method, setMethod] = useState<"file" | "picker">("file");
  const finish = () => { onClose(); onImported?.(); };
  if (receipt) return <ImportDialogFrame title="Importar contactos" onClose={finish}>
    <ImportResult receipt={receipt} onDone={finish} destination={contactsDestination ? <a className="button primary" href="/contactos">Ver contactos</a> : undefined} />
  </ImportDialogFrame>;
  return <ImportDialogFrame title="Importar contactos" onClose={onClose} busy={busy}>
    <ImportTabs id={id} label="Método de importación" items={picker ? ["file", "picker"] : ["file"]}
      labels={{ file: "Desde archivo", picker: "Desde el celular" }} value={method} disabled={busy}
      onChange={setMethod} commonPanel />
    <div className="contact-import-content contact-methods">
      <div className="contact-import-file-panel" role="tabpanel" aria-labelledby={`${id}-${method}`} id={`${id}-panel`}>
        <VCardImportPanel key={method} picker={method === "picker" ? picker : null} onBusy={setBusy}
          onResult={setReceipt} presentation="dialog" sourceHelp={<VCardHelp inline />} />
      </div>
    </div>
  </ImportDialogFrame>;
}
