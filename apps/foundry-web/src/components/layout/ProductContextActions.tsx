import { createContext, useContext, useEffect, useMemo, type Dispatch, type ReactNode, type SetStateAction } from "react";

type ProductContextActionsSetter = Dispatch<SetStateAction<ReactNode | null>>;
type ProductContextMenuSetter = Dispatch<SetStateAction<ReactNode | null>>;
type ProductContextCrumbSetter = Dispatch<SetStateAction<ReactNode | null>>;
export type ProductContextMode = "default" | "resource";
type ProductContextModeSetter = Dispatch<SetStateAction<ProductContextMode>>;
export type ProductApplicationHomeHandler = () => void;
type ProductApplicationHomeHandlerSetter = Dispatch<SetStateAction<ProductApplicationHomeHandler | null>>;
type ProductContextSlots = {
  setActions: ProductContextActionsSetter;
  setApplicationHome?: ProductApplicationHomeHandlerSetter;
  setCrumb: ProductContextCrumbSetter;
  setMenu: ProductContextMenuSetter;
  setMode?: ProductContextModeSetter;
};

const ProductContextActionsContext = createContext<ProductContextSlots | null>(null);

export function ProductContextActionsProvider({
  children,
  setActions,
  setApplicationHome,
  setCrumb,
  setMenu,
  setMode
}: {
  children: ReactNode;
  setActions: ProductContextActionsSetter;
  setApplicationHome?: ProductApplicationHomeHandlerSetter;
  setCrumb: ProductContextCrumbSetter;
  setMenu: ProductContextMenuSetter;
  setMode?: ProductContextModeSetter;
}) {
  const value = useMemo(
    () => ({ setActions, setApplicationHome, setCrumb, setMenu, setMode }),
    [setActions, setApplicationHome, setCrumb, setMenu, setMode]
  );

  return (
    <ProductContextActionsContext.Provider value={value}>
      {children}
    </ProductContextActionsContext.Provider>
  );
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
