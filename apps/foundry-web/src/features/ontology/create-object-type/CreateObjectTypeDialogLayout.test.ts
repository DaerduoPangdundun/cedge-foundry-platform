import { describe, expect, it } from "vitest";
import { createObjectTypeFooterState } from "./CreateObjectTypeDialogLayout";

describe("createObjectTypeFooterState", () => {
  it("matches the official helper footer for valid intermediate steps", () => {
    expect(createObjectTypeFooterState({
      activeStep: 0,
      canContinue: true,
      canCreateDraft: true
    })).toEqual({
      showBack: false,
      showCreate: false,
      showNext: true
    });
  });

  it("offers early Create instead of Next when the current step is incomplete", () => {
    expect(createObjectTypeFooterState({
      activeStep: 3,
      canContinue: false,
      canCreateDraft: true
    })).toEqual({
      showBack: true,
      showCreate: true,
      showNext: false
    });
  });

  it("shows Back and Create on the save-location step", () => {
    expect(createObjectTypeFooterState({
      activeStep: 4,
      canContinue: false,
      canCreateDraft: true
    })).toEqual({
      showBack: true,
      showCreate: true,
      showNext: false
    });
  });
});
