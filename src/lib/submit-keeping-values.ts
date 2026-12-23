import { startTransition, type FormEvent } from "react";

/**
 * Sends a form to a useActionState action without React's automatic form reset. With
 * `<form action={...}>` React clears every uncontrolled field once the action returns, also when it
 * returns an error to show, so the person would have to type everything again. The button that sent
 * the form (its name/value, e.g. intent=confirm) is kept; the active-store guard has already added its
 * hidden field in the capture phase.
 */
export function submitKeepingValues(dispatch: (data: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const data = new FormData(event.currentTarget, submitter instanceof HTMLElement ? submitter : null);
    startTransition(() => dispatch(data));
  };
}
