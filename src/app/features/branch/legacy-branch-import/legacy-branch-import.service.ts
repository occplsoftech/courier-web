import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';

export type BranchImportAction = 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'ERROR';

export interface BranchImportLine {
  row: number; oldCode: string | null; oldName: string | null; action: BranchImportAction;
  branchId: string | null; branchCode: string | null; branchName: string | null;
  city: string | null; district: string | null; state: string | null; message: string | null; warnings: string[];
  /** A new branch's login, in the import result only (shown once). */
  login?: string | null; temporaryPassword?: string | null;
}
export interface BranchImportReport {
  applied: boolean; rows: number; create: number; update: number; unchanged: number; errors: number;
  branches: { id: string; code: string; name: string }[];
  lines: BranchImportLine[];
  /** The first password every new branch login gets (role Branch Manager); changed at first sign-in. */
  defaultPassword?: string | null;
}

const BASE = '/legacy-branches/import';

function form(file: File, choices: Record<string, string>): FormData {
  const f = new FormData();
  f.append('file', file);
  if (Object.keys(choices).length) f.append('choices', JSON.stringify(choices));
  return f;
}

/** Import old branches: the old branch master, checked then imported (company admins). */
@Injectable({ providedIn: 'root' })
export class LegacyBranchImportService {
  private readonly api = inject(ApiService);
  /** A blank branch master: the columns read, an example row and notes (default password). */
  template() { return this.api.getBlob(`${BASE}/template`); }
  preview(file: File, choices: Record<string, string>) { return this.api.post<BranchImportReport>(`${BASE}/preview`, form(file, choices)); }
  apply(file: File, choices: Record<string, string>) { return this.api.post<BranchImportReport>(BASE, form(file, choices)); }
}
