import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';
import { FixedUse, MarginReport, ReportKind, Scorecard } from './billing-report.model';

const BASE = '/vendor-billing/reports';

@Injectable({ providedIn: 'root' })
export class BillingReportService {
  private readonly api = inject(ApiService);
  margins(from: string, to: string) { return this.api.get<MarginReport>(`${BASE}/margins`, { from, to }); }
  scorecard(from: string, to: string) { return this.api.get<Scorecard[]>(`${BASE}/scorecard`, { from, to }); }
  fixedUse(from: string, to: string) { return this.api.get<FixedUse[]>(`${BASE}/fixed-use`, { from, to }); }
  export(report: ReportKind, from: string, to: string) { return this.api.getBlob(`${BASE}/export`, { report, from, to }); }
}
