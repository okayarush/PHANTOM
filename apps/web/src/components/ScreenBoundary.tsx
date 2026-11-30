import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button, StatePanel } from "@/components/ui";

/**
 * Keeps one destination's failure from blanking the whole app: the shell, navigation and
 * PHANTOM AI stay usable, and the visitor can retry or move elsewhere.
 */
export class ScreenBoundary extends Component<{ children: ReactNode; resetKey: string }, { error: Error | null }> {
  override state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("PHANTOM screen error", error, info.componentStack);
  }

  override componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  override render() {
    if (this.state.error) {
      return (
        <div className="page" style={{ maxWidth: 760 }}>
          <StatePanel
            kind="error"
            title="This part of PHANTOM couldn't be shown"
            body="Something in this view failed to render. Your data is unaffected. Try again, or open another destination."
            action={
              <Button variant="primary" onClick={() => this.setState({ error: null })}>
                Try again
              </Button>
            }
          />
        </div>
      );
    }
    return this.props.children;
  }
}
