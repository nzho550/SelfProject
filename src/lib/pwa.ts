import { useSyncExternalStore } from "react";
import { registerSW } from "virtual:pwa-register";

/**
 * Service worker updates wait for the user ("prompt" mode) instead of reloading the page
 * by themselves, so an update can never wipe a measurement that's half typed in.
 */
let updateReady = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    updateReady = true;
    notify();
  },
});

export function applyUpdate() {
  void updateSW(true); // activates the waiting worker, then reloads
}

export function useUpdateReady(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => updateReady,
  );
}
