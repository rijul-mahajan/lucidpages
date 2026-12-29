import { useState } from "react";
import { signIn } from "../core/account";
import { toast } from "./toast";

export function ContinueWithGoogle({ onDone }: { onDone?: () => void }) {
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    try {
      await signIn();
      onDone?.();
    } catch (error) {
      console.warn("[LucidPages]", error);
      toast("Sign-in didn't finish. Try again.");
    }
    setBusy(false);
  };
  return (
    <button type="button" className="button small" disabled={busy} onClick={() => void start()}>
      {busy && <span className="spinner" />}
      Continue with Google
    </button>
  );
}
