import { Injectable } from '@angular/core';
import * as L from 'leaflet';
import { DayRoute, LiveStaff } from './delivery-tracking.model';

export interface PinView {
  staff: LiveStaff; grey: boolean; label: string;
  /** Fill colour, and where: the last point, or the In place for someone In on the website. */
  color: string; point: { latitude: number; longitude: number };
  /** No live position: drawn hollow with its label always shown. */
  fixed?: boolean;
}

/**
 * Thin Leaflet wrapper. All map drawing lives here so the page logic can be tested with a
 * stub (jsdom cannot render tiles). Uses circle markers / divIcons, so no marker image
 * assets are needed.
 */
@Injectable()
export class TrackingMap {
  private map: L.Map | null = null;
  private pins = new Map<string, L.CircleMarker>();
  private routeLayer: L.LayerGroup | null = null;
  private onPick: (userId: string) => void = () => undefined;

  init(el: HTMLElement, onPick: (userId: string) => void): void {
    this.onPick = onPick;
    this.map = L.map(el).setView([20.5937, 78.9629], 5);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(this.map);
  }

  setPins(pins: PinView[]): void {
    if (!this.map) return;
    for (const m of this.pins.values()) m.remove();
    this.pins.clear();
    const bounds: L.LatLngExpression[] = [];
    for (const p of pins) {
      const ll: L.LatLngExpression = [p.point.latitude, p.point.longitude];
      const m = L.circleMarker(ll, p.fixed
        ? { radius: 9, color: p.color, weight: 3, fillColor: '#fff', fillOpacity: 1 }
        : { radius: 9, color: '#fff', weight: 2, fillColor: p.color, fillOpacity: 1 })
        // Grey (silent) and fixed pins keep their label on screen, so they never read as "standing still".
        .bindTooltip(`${p.staff.name}${p.label ? ' - ' + p.label : ''}`,
          p.grey || p.fixed ? { permanent: true, direction: 'top', offset: [0, -8] } : undefined)
        .on('click', () => this.onPick(p.staff.userId))
        .addTo(this.map);
      this.pins.set(p.staff.userId, m);
      bounds.push(ll);
    }
  }

  fitPins(): void {
    if (!this.map || !this.pins.size) return;
    this.map.fitBounds(L.featureGroup([...this.pins.values()]).getBounds().pad(0.2), { maxZoom: 15 });
  }

  setRoute(route: DayRoute | null, fmt: (iso: string) => string): void {
    if (!this.map) return;
    this.routeLayer?.remove();
    this.routeLayer = null;
    if (!route) return;
    const g = L.layerGroup();
    const line = route.points.map((p) => [p.latitude, p.longitude] as L.LatLngTuple);
    if (line.length) L.polyline(line, { color: '#2563eb', weight: 4 }).addTo(g);
    for (const p of route.podPoints) {
      L.circleMarker([p.latitude, p.longitude], { radius: 5, color: '#fff', weight: 1, fillColor: '#d9480f', fillOpacity: 1 })
        .bindTooltip(`${p.trackingNumber} ${fmt(p.capturedAt)}`, { permanent: true, direction: 'top', offset: [0, -4] })
        .addTo(g);
    }
    g.addTo(this.map);
    this.routeLayer = g;
    const pts = [...line, ...route.podPoints.map((p) => [p.latitude, p.longitude] as L.LatLngTuple)];
    if (pts.length) this.map.fitBounds(L.latLngBounds(pts).pad(0.2), { maxZoom: 16 });
  }

  destroy(): void {
    this.map?.remove();
    this.map = null;
    this.pins.clear();
    this.routeLayer = null;
  }
}
