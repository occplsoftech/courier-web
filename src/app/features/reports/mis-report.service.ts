import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from '@core/services/api.service';

/** MIS = sheet "MIS", ACCOUNT = "account mis", SHIPMENT = "shipment report" of the company's MIS workbook. */
export type MisReportKind = 'MIS' | 'ACCOUNT' | 'SHIPMENT';

export interface MisColumn { key: string; header: string; type: 'text' | 'date' | 'datetime' | 'number' | 'money' | 'int'; }

/** Mirrors backend `StaffMisReportService.Table`. Empty cells are left out of a row. */
/** Totals over the whole filtered range, not just the page. */
export interface MisSummary { shipments: number; weight: number; amount: number; gst: number; }

export interface MisTable {
  report: MisReportKind; columns: MisColumn[]; rows: Record<string, string | number | null>[]; summary?: MisSummary;
  page: number; size: number; totalElements: number; totalPages: number;
}

export interface MisQuery {
  from: string; to: string; branchId?: string | null; businessCustomerId?: string | null; includeCancelled?: boolean;
}

/** `/api/v1/mis-reports/{report}` and `/export`. The backend scopes a branch user to their own branch. */
@Injectable({ providedIn: 'root' })
export class MisReportService {
  private readonly api = inject(ApiService);

  page(kind: MisReportKind, q: MisQuery, page: number, size: number): Observable<MisTable> {
    return this.api.get<MisTable>(`/mis-reports/${kind.toLowerCase()}`, clean({ ...q, page, size }));
  }

  export(kind: MisReportKind, q: MisQuery): Observable<Blob> {
    return this.api.getBlob(`/mis-reports/${kind.toLowerCase()}/export`, clean({ ...q }));
  }
}

function clean(q: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(q).filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== false));
}
