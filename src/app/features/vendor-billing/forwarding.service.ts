import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';
import { API } from '@core/config/api-endpoints';
import { BoxException, BoxView, CostEstimate, HubDetail, HubManifest, HubReceipt, VendorPickupOtp } from './forwarding.model';

/** The forwarding manifest (vendor billing phase 8): estimate, vendor pickup OTP, box weighing and the vendor hub check-in. */
@Injectable({ providedIn: 'root' })
export class ForwardingService {
  private readonly api = inject(ApiService);

  estimate(manifestId: string, coLoaderId: string | null) {
    return this.api.get<CostEstimate>(`${API.manifests}/${manifestId}/cost-estimate`, coLoaderId ? { coLoaderId } : {});
  }
  vendorPickupOtp(manifestId: string) {
    return this.api.post<VendorPickupOtp>(`${API.shipmentMovement}/dispatch-otp/vendor`, { manifestId });
  }

  boxByLabel(label: string) { return this.api.get<BoxView>('/shipment-boxes/by-label', { label }); }
  weigh(boxId: string, body: FormData) { return this.api.post<BoxView>(`/shipment-boxes/${boxId}/weight`, body); }
  weighPhoto(boxId: string) { return this.api.get<{ url: string | null }>(`/shipment-boxes/${boxId}/weight-photo`); }

  hubManifests() { return this.api.get<HubManifest[]>('/partner-portal/manifests'); }
  hubDetail(manifestId: string) { return this.api.get<HubDetail>(`/forwarding/manifests/${manifestId}/hub`); }
  receive(manifestId: string, labels: string[]) {
    return this.api.post<HubReceipt>(`/forwarding/manifests/${manifestId}/hub-receipt`, { labels });
  }
  exceptions(open: boolean) { return this.api.get<BoxException[]>('/forwarding/box-exceptions', { open }); }
  resolve(id: string, resolution: string) { return this.api.post<BoxException>(`/forwarding/box-exceptions/${id}/resolve`, { resolution }); }
}
