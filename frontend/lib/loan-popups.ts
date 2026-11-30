import { useSyncExternalStore } from "react";

export function loanPopupsEnabled(id?: number) {
  return id != null && localStorage.getItem(`labcontrol.loan-popups.${id}`) !== "off";
}

export function setLoanPopups(id: number, enabled: boolean) {
  localStorage.setItem(`labcontrol.loan-popups.${id}`, enabled ? "on" : "off");
  window.dispatchEvent(new Event("loan-popups"));
}

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener("loan-popups", callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener("loan-popups", callback);
  };
}

export function useLoanPopups(id?: number) {
  return useSyncExternalStore(subscribe, () => loanPopupsEnabled(id), () => false);
}
