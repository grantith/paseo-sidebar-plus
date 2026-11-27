import { useSettings } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useRef } from "react";
import {
  type DisplaySettings,
  type FieldPlacement,
  type HostColor,
  type RowField,
  deviceDisplaySettings,
  displaySettings,
} from "../shared/display-settings";
import { type FilterKind, type Filters, filtersSchema, toggleEntry } from "../shared/filters";

const NO_FILTERS: Filters = filtersSchema.parse(undefined);
const NO_HOST_COLORS: Readonly<Record<string, HostColor>> = {};

/**
 * Host-scoped display settings (shared across devices) plus setters for a field's placement and the view
 * options, and setters for this device's filters and host colors.
 */
export function useDisplaySettings() {
  const state = useSettings(displaySettings);
  const device = useSettings(deviceDisplaySettings);
  const migrationAttempted = useRef(false);
  useEffect(() => {
    if (migrationAttempted.current || state.status !== "ready" || device.status !== "ready") return;
    if (state.revision !== "missing" || device.revision === "missing") return;
    migrationAttempted.current = true;
    // Only copy fields accepted by the host display schema, never device filters or host IDs.
    const legacy = device.values;
    void Promise.resolve(displaySettings.migrate?.(legacy, 1) ?? legacy).then((values) => {
      const parsed = displaySettings.schema.safeParse(values);
      if (parsed.success) void state.save(parsed.data, "missing");
    });
  }, [state, device]);
  const filters = device.status === "ready" ? device.values.filters : NO_FILTERS;
  const update = useCallback(
    (patch: (values: DisplaySettings) => DisplaySettings): Promise<boolean> => {
      if (state.status !== "ready") return Promise.resolve(false);
      return state.save(patch(state.values), state.revision);
    },
    [state],
  );
  const setFieldPlacement = useCallback(
    (field: RowField, placement: FieldPlacement): Promise<boolean> =>
      update((values) => ({ ...values, fields: { ...values.fields, [field]: placement } })),
    [update],
  );
  const setOption = useCallback(
    <Key extends Exclude<keyof DisplaySettings, "fields">>(key: Key, value: DisplaySettings[Key]): Promise<boolean> =>
      update((values) => ({ ...values, [key]: value })),
    [update],
  );
  const setHostColor = useCallback(
    (serverId: string, color: HostColor): Promise<boolean> =>
      device.status !== "ready" ? Promise.resolve(false) : device.save(
        { ...device.values, hostColors: { ...device.values.hostColors, [serverId]: color } }, device.revision,
      ),
    [device],
  );
  const updateFilters = useCallback(
    (patch: (current: Filters) => Filters): Promise<boolean> => {
      if (device.status !== "ready") return Promise.resolve(false);
      return device.save({ ...device.values, filters: patch(device.values.filters) }, device.revision);
    },
    [device],
  );
  /** Toggles one key in a filter's stored list (stale keys stay, as in Paseo). */
  const toggleFilter = useCallback(
    (kind: FilterKind, key: string): Promise<boolean> =>
      updateFilters((current) => ({ ...current, [kind]: toggleEntry(current[kind], key) })),
    [updateFilters],
  );
  /** Clears one filter, or every filter when no kind is given. */
  const clearFilters = useCallback(
    (kind?: FilterKind): Promise<boolean> =>
      updateFilters((current) => (kind ? { ...current, [kind]: [] } : { hosts: [], projects: [], labels: [] })),
    [updateFilters],
  );
  const hostColors = device.status === "ready" ? device.values.hostColors : NO_HOST_COLORS;
  return { state, filters, hostColors, deviceReady: device.status === "ready", setFieldPlacement, setOption, setHostColor, toggleFilter, clearFilters };
}
