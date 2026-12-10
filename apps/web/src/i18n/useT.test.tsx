import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { useLanguage } from "./language";
import { useT } from "./useT";

function Label() {
  const t = useT();
  return <p>{t("common.cancel")}</p>;
}

describe("useT", () => {
  beforeEach(() => {
    useLanguage.getState().setLang("en");
  });

  it("re-renders in Vietnamese after setLang", () => {
    render(<Label />);
    expect(screen.getByText("Cancel")).toBeInTheDocument();
    act(() => {
      useLanguage.getState().setLang("vi");
    });
    expect(screen.getByText("Hủy")).toBeInTheDocument();
  });
});
