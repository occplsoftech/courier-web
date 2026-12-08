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
  /** Filters set on the headings, by column key (Shipment Report only); left out when there are none. */
  columns?: Partial<Record<string, MisColumnFilter>>;
}

/** The cell contains `contains` (when given) and is one of `values` or, with `exclude`, none of them; '' is a blank cell. */
export interface MisColumnFilter { contains: string; exclude: boolean; values: string[]; }

export interface MisColumnValues { values: { value: string; count: number }[]; more: boolean; }

/** `/api/v1/mis-reports/{report}` and `/export`. The backend scopes a branch user to their own branch. */
@Injectable({ providedIn: 'root' })
export class MisReportService {
  private readonly api = inject(ApiService);

  page(kind: MisReportKind, q: MisQuery, page: number, size: number): Observable<MisTable> {
    const path = `/mis-reports/${kind.toLowerCase()}`;
    return q.columns ? this.api.post<MisTable>(`${path}/search`, { ...q, page, size }) : this.api.get<MisTable>(path, clean({ ...q, page, size }));
  }

  export(kind: MisReportKind, q: MisQuery): Observable<Blob> {
    const path = `/mis-reports/${kind.toLowerCase()}/export`;
    return q.columns ? this.api.postBlob(path, q) : this.api.getBlob(path, clean({ ...q }));
  }

  /** The different values of a column that contain the text, within every other filter. */
  values(kind: MisReportKind, q: MisQuery, column: string, contains: string): Observable<MisColumnValues> {
    return this.api.post<MisColumnValues>(`/mis-reports/${kind.toLowerCase()}/values/${column}?q=${encodeURIComponent(contains)}`, q);
  }
}

function clean(q: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(q).filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== false));
}
