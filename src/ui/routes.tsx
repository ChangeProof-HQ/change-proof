import type { RouteObject } from 'react-router';
import { ChangeWorkspace } from './features/change-workspace/ChangeWorkspace';
import { ImpactWorkspace } from './features/impact-workspace/ImpactWorkspace';
import { NotFound } from './features/not-found/NotFound';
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
    path: '/settings',
    element: <Settings />,
  },
  {
    path: '*',
    element: <NotFound />,
  },
];
