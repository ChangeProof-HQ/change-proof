import { createContext, useContext } from 'react';

export interface ForgeRuntimeContextValue {
  siteUrl: string | null;
  accountId?: string | null;
}

const ForgeRuntimeContext = createContext<ForgeRuntimeContextValue>({
  siteUrl: null,
  accountId: null,
});

export const ForgeRuntimeProvider = ForgeRuntimeContext.Provider;

export function useForgeRuntimeContext(): ForgeRuntimeContextValue {
  return useContext(ForgeRuntimeContext);
}
