import type { PickedContact } from "./vcardImport";

const fields = ["name", "email", "tel"] as const;
export type Picker = {
  getProperties(): Promise<string[]>;
  select(properties: readonly string[], options: { multiple: true }): Promise<PickedContact[]>;
};

// Probe before the click: select() needs the original user activation.
export async function availableContactPicker(): Promise<Picker | null> {
  try {
    if (!window.isSecureContext || window.top !== window) return null;
    const { userAgent, contacts, userAgentData } = navigator as Navigator & {
      contacts?: Picker;
      userAgentData?: { brands: { brand: string }[] };
    };
    if (!/Android/.test(userAgent) || !/Chrome\//.test(userAgent) ||
        /SamsungBrowser|EdgA|OPR\/|; wv\)/.test(userAgent)) return null;
    if (userAgentData?.brands && !userAgentData.brands.some(b => b.brand === "Google Chrome")) return null;
    if (typeof contacts?.select !== "function" || typeof contacts.getProperties !== "function") return null;
    const supported = await contacts.getProperties();
    return fields.every(field => supported.includes(field)) ? contacts : null;
  } catch {
    return null;
  }
}

export async function chooseContacts(picker: Picker) {
  try {
    const selected = await picker.select(fields, { multiple: true });
    return selected.length ? selected : null;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return null;
    throw error;
  }
}
