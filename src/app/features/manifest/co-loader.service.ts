import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';
import { CoLoader, ShipwayCarrier, ShipwayUserCourier } from '@core/models/shipment.model';

/** Masters → Co-Loaders: GET/POST/PUT /api/v1/co-loaders. */
@Injectable({ providedIn: 'root' })
export class CoLoaderService {
  private readonly api = inject(ApiService);
  list(all = false) { return this.api.get<CoLoader[]>('/co-loaders', { all }); }
  create(body: Partial<CoLoader>) { return this.api.post<CoLoader>('/co-loaders', body); }
  update(id: string, body: Partial<CoLoader>) { return this.api.put<CoLoader>(`/co-loaders/${id}`, body); }
  /** Shipway's courier list; fails with 400 until Shipway is connected in Courier Integrations. */
  /** Check now: asks Shipway at once about every tracked shipment of one DRS. */
  shipwayCheck(drsNumber: string) { return this.api.post<{ asked: number }>(`/shipway/check?drsNumber=${encodeURIComponent(drsNumber)}`, null); }
  /** Delivery users that stand for a courier ("Dns Bluedart") and their Shipway courier. */
  shipwayUserCouriers() { return this.api.get<ShipwayUserCourier[]>('/shipway/user-couriers'); }
  setShipwayUserCourier(userId: string, carrierId: number, carrierName: string) {
    return this.api.put<ShipwayUserCourier>(`/shipway/user-couriers/${userId}`, { carrierId, carrierName });
  }
  removeShipwayUserCourier(userId: string) { return this.api.delete<void>(`/shipway/user-couriers/${userId}`); }
  shipwayCarriers() { return this.api.get<ShipwayCarrier[]>('/shipway/carriers'); }
}
