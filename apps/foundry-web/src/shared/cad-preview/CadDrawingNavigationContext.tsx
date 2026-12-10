import {createContext,useContext,type ReactNode} from "react";

export type CadDrawingNavigation="legacy"|"blender";
const CadDrawingNavigationContext=createContext<CadDrawingNavigation>("legacy");
/** CAD-only opt-in; existing shared previews retain their established input behavior. */
export function CadDrawingNavigationProvider({navigation,children}:{navigation:CadDrawingNavigation;children:ReactNode}){
  return <CadDrawingNavigationContext.Provider value={navigation}>{children}</CadDrawingNavigationContext.Provider>;
}
export const useCadDrawingNavigation=()=>useContext(CadDrawingNavigationContext);
