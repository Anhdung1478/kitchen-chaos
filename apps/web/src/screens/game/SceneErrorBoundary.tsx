import { Component, type ReactNode } from "react";
import { NoRuntimePanel } from "./NoRuntimePanel";

/**
 * Catches a scene that cannot render: a browser that cannot start WebGL, or a lazy scene chunk that
 * failed to download (React.lazy keeps the rejection, so retrying in place would fail again). The
 * Reload / Leave room panel takes the place of everything in it, the layers over the scene too.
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
