import { createContext, useContext } from "react";

export const KeepAliveRoutesContext = createContext(false);

export function useIsKeepAliveHosted(): boolean {
  return useContext(KeepAliveRoutesContext);
}
