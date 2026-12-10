import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';

export type CustomerImportAction = 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'SKIPPED' | 'ERROR';

export interface CustomerImportLine { row: number; code: string | null; name: string | null; action: CustomerImportAction; message: string | null; warnings: string[]; }
export interface ChargeImportLine { row: number; customer: string | null; mode: string | null; action: CustomerImportAction; message: string | null; }
export interface NameCount { name: string; rows: number; }
export interface ImportOption { id: string; code: string; name: string; }

export interface CustomerImportReport {
  applied: boolean;
  customers: number; create: number; update: number; unchanged: number; skipped: number; errors: number; warnings: number;
  chargeRows: number; chargesApplied: number; chargesSkipped: number;
  unmatchedChargeCustomers: NameCount[];
  unmatchedModes: NameCount[];
  serviceTypes: ImportOption[];
  customerLines: CustomerImportLine[];
  chargeLines: ChargeImportLine[];
  /** Business customers already here, to pick for a Fuel Master name that did not match. */
  businessCustomers?: ImportOption[];
}

/** The admin's picks: old charges customer name → customer code; old mode → service type id. */
export interface CustomerImportChoices { customers: Record<string, string>; modes: Record<string, string>; }

const BASE = '/legacy-customers/import';

function form(customers: File | null, charges: File | null, choices: CustomerImportChoices): FormData {
  const f = new FormData();
  if (customers) f.append('customers', customers);
  if (charges) f.append('charges', charges);
  if (Object.keys(choices.customers).length) f.append('customerChoices', JSON.stringify(choices.customers));
  if (Object.keys(choices.modes).length) f.append('modeChoices', JSON.stringify(choices.modes));
  return f;
}

/** Import old business customers: the old customer master and / or the Fuel Master, checked then imported (company admins). */
@Injectable({ providedIn: 'root' })
export class LegacyCustomerImportService {
  private readonly api = inject(ApiService);

  preview(customers: File | null, charges: File | null, choices: CustomerImportChoices) {
    return this.api.post<CustomerImportReport>(`${BASE}/preview`, form(customers, charges, choices));
  }

  apply(customers: File | null, charges: File | null, choices: CustomerImportChoices) {
    return this.api.post<CustomerImportReport>(BASE, form(customers, charges, choices));
  }
}
