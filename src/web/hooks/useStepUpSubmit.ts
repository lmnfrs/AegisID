import { useState } from 'react';
import { confirmWithPasskey } from '../lib/stepup';

// Matches STEPUP_REQUIRED in src/worker/lib/stepup.ts. Other 403s, such as a lost admin role, differ.
const STEP_UP_REQUIRED = 'Confirm with an existing passkey first';

// Runs a sensitive action from a dialog. If the step-up window is closed, needsConfirm turns true and
// the next submit asks for a passkey, then runs the action. The dialog keeps its input throughout.
export function useStepUpSubmit(slug: string) {
  const [isBusy, setIsBusy] = useState(false);
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (action: () => Promise<void>) => {
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      if (needsConfirm) {
        await confirmWithPasskey(slug);
        setNeedsConfirm(false);
      }
      await action();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Something went wrong. Please try again.';
      if (message === STEP_UP_REQUIRED) setNeedsConfirm(true);
      else setError(message);
    } finally {
      setIsBusy(false);
    }
  };

  const reset = () => {
    setNeedsConfirm(false);
    setError(null);
  };

  return { isBusy, needsConfirm, error, setError, submit, reset };
}
