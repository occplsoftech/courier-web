import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';

export type LegacyAction = 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'ERROR';

export interface LegacyPlannedRow {
  row: number;
  orderId: string | null;
  customer: string | null;
  consignee: string | null;
  destination: string | null;
  oldStatus: string | null;
  status: string | null;
  branch: string | null;
  action: LegacyAction;
  message: string | null;
}

export interface LegacyBranchMatch { oldName: string; rows: number; branchId: string | null; branchName: string | null; }
export interface LegacyOurBranch { id: string; code: string; name: string; }

export interface LegacyImportReport {
  applied: boolean;
  rows: number;
  create: number;
  update: number;
  unchanged: number;
  errors: number;
  byStatus: Record<string, number>;
  branches: LegacyBranchMatch[];
  ourBranches: LegacyOurBranch[];
  unmatchedCustomers: { name: string; rows: number }[];
  lines: LegacyPlannedRow[];
}

const BASE = '/legacy-shipments/import';

function form(file: File, branches: Record<string, string>): FormData {
  const f = new FormData();
  f.append('file', file);
  if (Object.keys(branches).length) f.append('branches', JSON.stringify(branches));
  return f;
}

/** Import old shipments: the old software's export, checked then imported (company admins). */
@Injectable({ providedIn: 'root' })
export class LegacyImportService {
  private readonly api = inject(ApiService);

  /** A blank sheet with every column read, two sample rows and the values understood. */
  template() {
    return this.api.getBlob(`${BASE}/template`);
  }

  preview(file: File, branches: Record<string, string>) {
    return this.api.post<LegacyImportReport>(`${BASE}/preview`, form(file, branches));
  }

  apply(file: File, branches: Record<string, string>) {
    return this.api.post<LegacyImportReport>(BASE, form(file, branches));
  }
}
