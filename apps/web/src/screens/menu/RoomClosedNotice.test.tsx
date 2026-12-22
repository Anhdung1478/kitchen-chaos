import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { AppRoutes } from "../../app/routes";
import { useLanguage } from "../../i18n/language";
import { createT } from "../../i18n/translate";
import { useRoom } from "../../state/room";
import { useSession } from "../../state/session";

const t = createT("en");

function renderMenu() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useLanguage.getState().setLang("en");
  useSession.setState({
    status: "authenticated",
    user: { id: "u1", username: "chef_one", displayName: "Lan", chefId: "tomato" },
    notice: null,
  });
  useRoom.setState({ room: null, status: "connected", closedNotice: null });
});

describe("room-closed notice on the main menu", () => {
  it("shows nothing without a notice", () => {
    renderMenu();
    expect(screen.queryByTestId("menu-room-closed")).toBeNull();
  });

  it.each([
    ["closed", "menu.roomClosed"],
    ["idle", "menu.roomClosedIdle"],
    ["lost", "menu.roomLost"],
  ] as const)("shows the %s message in a status region", (notice, key) => {
    useRoom.setState({ closedNotice: notice });
    renderMenu();
    const box = screen.getByTestId("menu-room-closed");
    expect(box).toHaveAttribute("role", "status");
    expect(box).toHaveTextContent(t(key));
  });

  it("clears the store's notice when dismissed", async () => {
    useRoom.setState({ closedNotice: "idle" });
    renderMenu();
    await userEvent.click(screen.getByTestId("menu-room-closed-dismiss"));
    expect(useRoom.getState().closedNotice).toBeNull();
    expect(screen.queryByTestId("menu-room-closed")).toBeNull();
  });

  it("appears when the room closes while the menu is open", () => {
    renderMenu();
    act(() => useRoom.getState().setClosedNotice("closed"));
    expect(screen.getByTestId("menu-room-closed")).toHaveTextContent(t("menu.roomClosed"));
  });
});
