import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "./ui/Button";

export type ImportReceipt = { title: string; detail: string; attention?: boolean };

export function ImportResult({ receipt, onDone, destination }: { receipt: ImportReceipt; onDone: () => void; destination?: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  return <div className="import-receipt contact-import-file">
    <div className="contact-import-instructions" role={receipt.attention ? "alert" : "status"}>
      <h3 tabIndex={-1} ref={heading}>{receipt.title}</h3><p>{receipt.detail}</p>
    </div>
    <footer className="modal-actions contact-import-file-actions">
      <Button onClick={onDone} tone={destination ? "secondary" : "primary"}>Listo</Button>{destination}
    </footer>
  </div>;
}
