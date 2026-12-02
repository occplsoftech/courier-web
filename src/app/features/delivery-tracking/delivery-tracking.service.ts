import { Injectable, inject } from '@angular/core';
import { HttpContext } from '@angular/common/http';
import { ApiService, SILENT_ERRORS } from '@core/services/api.service';
import { DayRoute, LiveStaff } from './delivery-tracking.model';

/** /api/v1/delivery-staff — branch managers' live view of their delivery people. */
@Injectable({ providedIn: 'root' })
export class DeliveryTrackingService {
  private readonly api = inject(ApiService);

  live(branchId?: string | null) {
    return this.api.get<LiveStaff[]>('/delivery-staff/live', branchId ? { branchId } : undefined, silent());
  }
  route(userId: string, date: string) {
    return this.api.get<DayRoute>(`/delivery-staff/${userId}/route`, { date }, silent());
  }
}

/** The page shows failures inline, so skip the global error toast. */
function silent(): HttpContext { return new HttpContext().set(SILENT_ERRORS, true); }
