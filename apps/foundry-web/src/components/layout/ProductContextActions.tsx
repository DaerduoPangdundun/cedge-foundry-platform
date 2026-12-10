import { createContext, useContext, useEffect, useLayoutEffect, useMemo, type Dispatch, type ReactNode, type SetStateAction } from "react";
import type { WorkspaceDepartureGuard } from "./workspaceDeparture";

type ProductContextActionsSetter = Dispatch<SetStateAction<ReactNode | null>>;
type ProductContextMenuSetter = Dispatch<SetStateAction<ReactNode | null>>;
type ProductContextCrumbSetter = Dispatch<SetStateAction<ReactNode | null>>;
export type ProductContextMode = "default" | "resource";
type ProductContextModeSetter = Dispatch<SetStateAction<ProductContextMode>>;
export type ProductApplicationHomeHandler = () => void;
type ProductApplicationHomeHandlerSetter = Dispatch<SetStateAction<ProductApplicationHomeHandler | null>>;
type ProductContextSlots = {
  registerDepartureGuard?: (guard: WorkspaceDepartureGuard) => () => void;
  setActions: ProductContextActionsSetter;
  setApplicationHome?: ProductApplicationHomeHandlerSetter;
  setCrumb: ProductContextCrumbSetter;
  setMenu: ProductContextMenuSetter;
  setMode?: ProductContextModeSetter;
};

const ProductContextActionsContext = createContext<ProductContextSlots | null>(null);

export function useProductContextAvailable() {
  return useContext(ProductContextActionsContext) !== null;
}

export function ProductContextActionsProvider({
  children,
  registerDepartureGuard,
  setActions,
  setApplicationHome,
  setCrumb,
  setMenu,
  setMode
}: {
  children: ReactNode;
  registerDepartureGuard?: ProductContextSlots["registerDepartureGuard"];
  setActions: ProductContextActionsSetter;
  setApplicationHome?: ProductApplicationHomeHandlerSetter;
  setCrumb: ProductContextCrumbSetter;
  setMenu: ProductContextMenuSetter;
  setMode?: ProductContextModeSetter;
}) {
  const value = useMemo(
    () => ({ registerDepartureGuard, setActions, setApplicationHome, setCrumb, setMenu, setMode }),
    [registerDepartureGuard, setActions, setApplicationHome, setCrumb, setMenu, setMode]
  );

  return (
    <ProductContextActionsContext.Provider value={value}>
      {children}
    </ProductContextActionsContext.Provider>
  );
}

export function useProductDepartureGuard(guard: WorkspaceDepartureGuard | null) {
  const register = useContext(ProductContextActionsContext)?.registerDepartureGuard;
  useLayoutEffect(() => guard && register ? register(guard) : undefined, [guard, register]);
}

export function useProductContextActions(actions: ReactNode | null) {
  const slots = useContext(ProductContextActionsContext);

  useEffect(() => {
    if (!slots) return undefined;

    slots.setActions(actions);
    return () => {
      slots.setActions((currentActions) => (currentActions === actions ? null : currentActions));
    };
  }, [actions, slots]);
}

export function useProductApplicationHome(handler: ProductApplicationHomeHandler | null) {
  const slots = useContext(ProductContextActionsContext);

  useEffect(() => {
    if (!slots?.setApplicationHome) return undefined;

    slots.setApplicationHome(() => handler);
    return () => {
      slots.setApplicationHome?.((currentHandler) => (currentHandler === handler ? null : currentHandler));
    };
  }, [handler, slots]);
}

export function useProductContextMenu(menu: ReactNode | null) {
  const slots = useContext(ProductContextActionsContext);

  useEffect(() => {
    if (!slots) return undefined;

    slots.setMenu(menu);
    return () => {
      slots.setMenu((currentMenu) => (currentMenu === menu ? null : currentMenu));
    };
  }, [menu, slots]);
}

export function useProductContextCrumb(crumb: ReactNode | null) {
  const slots = useContext(ProductContextActionsContext);

  useEffect(() => {
    if (!slots) return undefined;

    slots.setCrumb(crumb);
    return () => {
      slots.setCrumb((currentCrumb) => (currentCrumb === crumb ? null : currentCrumb));
    };
  }, [crumb, slots]);
}

export function useProductContextMode(mode: ProductContextMode) {
  const slots = useContext(ProductContextActionsContext);

  useEffect(() => {
    if (!slots?.setMode) return undefined;

    slots.setMode(mode);
    return () => {
      slots.setMode?.((currentMode) => (currentMode === mode ? "default" : currentMode));
    };
  }, [mode, slots]);
}
