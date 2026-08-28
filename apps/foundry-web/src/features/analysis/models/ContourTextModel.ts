export type ContourTextState = {
  title: string;
  body: string;
  saved: boolean;
};

export const DEFAULT_CONTOUR_TEXT_STATE: ContourTextState = {
  title: "",
  body: "",
  saved: false
};

export function contourDefaultTextState(): ContourTextState {
  return { ...DEFAULT_CONTOUR_TEXT_STATE };
}

