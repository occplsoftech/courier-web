import { AppRole } from '../models/role.model';
import { AccessRequirement } from './permission.service';

type RightAccess = Pick<AccessRequirement, 'orRight' | 'orPermissions'>;

/** `roles` let in while they hold `permission`; a company-created role (e.g. CRM) holding it is let in too. */
function byRight(permission: string, ...roles: AppRole[]): Required<RightAccess> {
  return { orRight: { roles, permission }, orPermissions: [permission] };
}

/**
 * Pages opened by the right ticked in Assign Permissions, beside the roles that always had them. The sidebar entry, the
 * route and the buttons all read these, so a menu never leads to a refused page. Each mirrors the server's own rule.
 */
export const RIGHT = {
  branches: byRight('BRANCH_READ', AppRole.BRANCH_MANAGER, AppRole.CUSTOMER_SERVICE),
  hubs: byRight('HUB_READ', AppRole.CUSTOMER_SERVICE),
  company: byRight('COMPANY_READ', AppRole.BRANCH_MANAGER, AppRole.CUSTOMER_SERVICE),
  drivers: byRight('DRIVER_READ', AppRole.BRANCH_MANAGER, AppRole.CUSTOMER_SERVICE),
  roles: byRight('ROLE_READ', AppRole.BRANCH_MANAGER),
  users: byRight('USER_READ'),
  partnerApplications: byRight('PARTNER_APPLICATION_READ'),
  masters: { orRight: { roles: [AppRole.CUSTOMER_SERVICE], permission: 'MASTER_DATA_READ' } },
  rates: { orRight: { roles: [AppRole.CUSTOMER_SERVICE], permission: 'RATE_MASTER_READ' } },
  shipments: { orRight: { roles: [AppRole.CUSTOMER_SERVICE], permission: 'SHIPMENT_READ' } },
  assignDelivery: { orRight: { roles: [AppRole.CUSTOMER_SERVICE], permission: 'SHIPMENT_ASSIGN' } },
  editShipment: byRight('SHIPMENT_UPDATE', AppRole.CUSTOMER_SERVICE),
  uploadToShipment: byRight('SHIPMENT_UPLOAD', AppRole.CUSTOMER_SERVICE)
} satisfies Record<string, RightAccess>;
