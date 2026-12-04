import type { RouteObject } from 'react-router';
import { AuditTrail } from './features/audit-trail/AuditTrail';
import { CcbPacket } from './features/ccb-packet/CcbPacket';
import { ChangeWorkspace } from './features/change-workspace/ChangeWorkspace';
import { ImpactWorkspace } from './features/impact-workspace/ImpactWorkspace';
import { NotFound } from './features/not-found/NotFound';
import { Registry } from './features/registry/Registry';
import { Settings } from './features/settings/Settings';

/**
 * Single route table for the ChangeProof Custom UI (screens.md, NFR-031).
 */
export const appRoutes: RouteObject[] = [
  {
    path: '/',
    element: <ImpactWorkspace />,
  },
  {
    path: '/changes/:issueKey',
    element: <ChangeWorkspace />,
  },
  {
    path: '/changes/:issueKey/packet',
    element: <CcbPacket />,
  },
  {
    path: '/registry',
    element: <Registry />,
  },
  {
    path: '/audit',
    element: <AuditTrail />,
  },
  {
    path: '/settings',
    element: <Settings />,
  },
  {
    path: '*',
    element: <NotFound />,
  },
];
