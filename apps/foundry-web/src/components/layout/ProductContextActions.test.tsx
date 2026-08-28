// @vitest-environment happy-dom

import { act } from "react";
import type { Dispatch, SetStateAction } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ProductContextActionsProvider,
  useProductApplicationHome,
  type ProductApplicationHomeHandler
} from "./ProductContextActions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("product application home context", () => {
  it("registers the active application's home handler and removes it on unmount", () => {
    const onApplicationHome = vi.fn();
    let registeredHandler: ProductApplicationHomeHandler | null = null;
    const setApplicationHome: Dispatch<SetStateAction<ProductApplicationHomeHandler | null>> = (value) => {
      registeredHandler = typeof value === "function"
        ? (value as (current: ProductApplicationHomeHandler | null) => ProductApplicationHomeHandler | null)(
            registeredHandler
          )
        : value;
    };
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push({ container, root });

    act(() => {
      root.render(
        <ProductContextActionsProvider
          setActions={() => undefined}
          setApplicationHome={setApplicationHome}
          setCrumb={() => undefined}
          setMenu={() => undefined}
        >
          <ApplicationHomeRegistration handler={onApplicationHome} />
        </ProductContextActionsProvider>
      );
    });

    expect(registeredHandler).toBe(onApplicationHome);
    (registeredHandler as ProductApplicationHomeHandler | null)?.();
    expect(onApplicationHome).toHaveBeenCalledOnce();

    act(() => root.unmount());
    expect(registeredHandler).toBeNull();
    mountedRoots.length = 0;
  });
});

function ApplicationHomeRegistration({
  handler
}: {
  handler: ProductApplicationHomeHandler;
}) {
  useProductApplicationHome(handler);
  return null;
}
