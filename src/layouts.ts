import { useCallback, useRef, useState } from "react";
import { api } from "./api";
import { oneKeyForEachState } from "./controls";
import { layouts as t } from "./locales/en/layouts";
import type { BindingPreset } from "./types";

const selectedKey = "obd2joy.layout";
const MAX_NAME = 40;

/** A free name for a copy, short enough to be accepted. */
export function copyName(name: string, all: BindingPreset[]) {
  const used = new Set(all.map(l => l.name.toLowerCase()));
  for (let number = 1; ; number++) {
    const suffix = t.copy("", number);
    const next = [...name].slice(0, MAX_NAME - suffix.length).join("").trimEnd() + suffix;
    if (!used.has(next.toLowerCase())) return next;
  }
}

export interface Layouts {
  all: BindingPreset[];
  current: BindingPreset | null;
  /** The reason, or empty. */
  saveFailed: string;
  load: () => Promise<void>;
  select: (id: string) => void;
  change: (next: BindingPreset) => void;
  /** Without a source, the new layout has only the steering and the pedals. */
  create: (name: string, source?: BindingPreset) => Promise<void>;
  rename: (layout: BindingPreset, name: string) => Promise<void>;
  remove: (layout: BindingPreset) => Promise<void>;
  retrySave: () => void;
}

/** Holds the layouts and saves every change. */
export function useLayouts(): Layouts {
  const [all, setAll] = useState<BindingPreset[]>([]);
  const [selected, setSelected] = useState(() => localStorage.getItem(selectedKey) ?? "");
  const [saveFailed, setSaveFailed] = useState("");
  // Changes that are not on disk yet, by layout ID. A newer change replaces an older one.
  const waiting = useRef(new Map<string, BindingPreset>());
  const saving = useRef<Promise<void> | null>(null);

  const flush = useCallback(() => {
    const save = async () => {
      try {
        for (let next; (next = waiting.current.values().next().value);) {
          await api.saveLayout(next);
          if (waiting.current.get(next.id) === next) waiting.current.delete(next.id);
        }
        setSaveFailed("");
      } catch (e) {
        console.error("Could not save the layout", e);
        setSaveFailed(String(e));
      }
    };
    // With nothing to save, save() ends at once. finally() still runs after the assignment.
    saving.current ??= save().finally(() => { saving.current = null; });
    return saving.current;
  }, []);

  const select = useCallback((id: string) => {
    localStorage.setItem(selectedKey, id);
    setSelected(id);
  }, []);

  const load = useCallback(async () => {
    const stored = await api.listLayouts();
    // A change that is not saved must stay on the screen.
    setAll(stored.map(l => waiting.current.get(l.id) ?? oneKeyForEachState(l)));
  }, []);

  const change = (next: BindingPreset) => {
    setAll(prev => prev.map(l => l.id === next.id ? next : l));
    waiting.current.set(next.id, next);
    void flush();
  };

  const create = async (name: string, source?: BindingPreset) => {
    const created = await api.createLayout(name, source);
    await load();
    select(created.id);
  };

  const rename = async (layout: BindingPreset, name: string) => {
    await flush();
    await api.saveLayout({ ...layout, name });
    waiting.current.delete(layout.id);
    await load();
  };

  const remove = async (layout: BindingPreset) => {
    await flush();
    await api.deleteLayout(layout.id);
    waiting.current.delete(layout.id);
    await load();
  };

  return {
    all,
    current: all.find(l => l.id === selected) ?? all[0] ?? null,
    saveFailed, load, select, change, create, rename, remove,
    retrySave: () => void flush(),
  };
}
