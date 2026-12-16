import { Component, type ReactNode } from "react";
import { NoRuntimePanel } from "./NoRuntimePanel";

/**
 * Catches a scene that cannot render, most of all a lazy scene chunk that failed to download
 * (React.lazy keeps the rejection, so retrying in place would fail again), and shows the
 * Reload / Leave room panel instead of a blank app.
 */
export class SceneErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? <NoRuntimePanel /> : this.props.children;
  }
}
