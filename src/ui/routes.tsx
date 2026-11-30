import type { RouteObject } from 'react-router';
import { ImpactWorkspace } from './features/impact-workspace/ImpactWorkspace';
import { NotFound } from './features/not-found/NotFound';

/**
 * Single route table for the ChangeProof Custom UI.
 */
export const appRoutes: RouteObject[] = [
  {
    path: '/',
    element: <ImpactWorkspace />,
  },
  {
    path: '*',
    element: <NotFound />,
  },
];
