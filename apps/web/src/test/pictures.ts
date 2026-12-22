import { act } from "@testing-library/react";
import { vi } from "vitest";
import { loadPictures } from "../ui/pictures";

/** An image that does not load by itself (jsdom loads none): the test says when and how it ends. */
export class FakeImage {
  static made: FakeImage[] = [];
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  src = "";
  constructor() {
    FakeImage.made.push(this);
  }
}

/** Starts loading the picture sheets with FakeImages and gives them, unfinished. */
export function startPictures(): FakeImage[] {
  FakeImage.made = [];
  vi.stubGlobal("Image", FakeImage);
  loadPictures();
  return FakeImage.made;
}

/** Every picture sheet has loaded, for the rest of the test file. */
export function showPictures(): void {
  const images = startPictures();
  act(() => images.forEach((image) => image.onload?.()));
}
