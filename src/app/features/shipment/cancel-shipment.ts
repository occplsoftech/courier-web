import { CANCELLABLE_STATUSES, ShipmentStatus } from '@core/models/shipment.model';

/**
 * Whether Cancel is offered: before the shipment has left the branch, or once delivered (owner, 2027-01-01) or in scan at a branch
 * (owner, 2027-01-02) to the Company Admin and a Branch Manager. The server checks the branch is theirs, that it is not being
 * returned to the sender and that no final invoice or cash bill charges it.
 */
export function canCancelShipment(status: ShipmentStatus, manager: boolean): boolean {
  return CANCELLABLE_STATUSES.includes(status) || (manager && (status === 'DELIVERED' || status === 'IN_SCAN'));
}

/** What the Cancel pop-up says; the server needs the reason. */
export function cancelShipmentPrompt(shipmentNumber: string, status: ShipmentStatus) {
  return {
    title: status === 'DELIVERED' ? 'Cancel delivered shipment' : 'Cancel shipment',
    message: status === 'DELIVERED'
      ? `${shipmentNumber} is already delivered. Cancel it? It will not be billed, and its wallet entries, COD and commissions are `
        + 'reversed. Money paid online stays received. This cannot be undone. If only the delivery is wrong, use Mark not delivered instead.'
      : status === 'IN_SCAN'
        ? `${shipmentNumber} is at a branch. Cancel it? It will not be billed, and its wallet entries, COD and commissions are reversed. `
          + 'Money paid online stays received. This cannot be undone. If the parcel must still be delivered, do not cancel it: put it on a DRS.'
        : `"${shipmentNumber}" will be cancelled. This cannot be undone.`,
    label: 'Reason', placeholder: 'Booked in error, customer request…', confirmLabel: 'Cancel Shipment', danger: true, maxLength: 255
  };
}
