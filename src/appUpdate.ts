import { useState } from "react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { api } from "./api";
import { settings } from "./locales/en/settings";

export interface AppUpdate {
  status: string | null;
  busy: boolean;
  available: boolean;
  run: () => Promise<void>;
  /** Checks in the background. A failed check shows no message, because the user did not ask for it. */
  checkQuietly: () => Promise<void>;
}

/** The answer of the update library when GitHub replies, but has no release file. The internet connection works then. */
const NO_RELEASE = "Could not fetch a valid release JSON from the remote";

/** Checks for an update, then installs it. Use it in the application shell: a download must
 * continue and report its result when the user opens another page. */
export function useAppUpdate(): AppUpdate {
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [update, setUpdate] = useState<Update | null>(null);

  const checkQuietly = async () => {
    try {
      const found = await check({ timeout: 15000 });
      if (!found) return;
      setUpdate(found);
      setStatus(settings.available(found.version));
    } catch (e) {
      console.error("App update check failed", e);
    }
  };

  const run = async () => {
    setBusy(true);
    try {
      if (update) {
        setStatus(settings.installing);
        try {
          await update.download();
        } catch (e) {
          console.error("App update download failed", e);
          return setStatus(settings.downloadFailed);
        }
        // The Windows installer ends this process at once. Release game output first.
        await api.stopSession();
        await update.install();
        await relaunch();
        return;
      }
      setStatus(settings.checking);
      const found = await check({ timeout: 15000 });
      setUpdate(found);
      setStatus(found ? settings.available(found.version) : settings.latest);
    } catch (e) {
      console.error("App update failed", e);
      setStatus(update ? settings.installFailed : String(e).includes(NO_RELEASE) ? settings.noUpdateInfo : settings.checkFailed);
    } finally {
      setBusy(false);
    }
  };

  return { status, busy, available: !!update, run, checkQuietly };
}
