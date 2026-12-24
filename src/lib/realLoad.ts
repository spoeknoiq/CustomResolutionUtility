import type { Monitor } from '../types';
import type { RawRegistryMonitor } from './realApi';
import { loadDisplay, stateToData, standardCatalog, type DisplayState } from './display';

export interface RealRuntime {
  states: Record<string, DisplayState>;
  raws: Record<string, RawRegistryMonitor>;
}

export interface RealLoadedData {
  monitors: Monitor[];
  runtime: RealRuntime;
}

export function loadRealData(raws: RawRegistryMonitor[], mode?: 'temporary' | 'permanent'): RealLoadedData {
  const monitors: Monitor[] = [];
  const states: Record<string, DisplayState> = {};
  const rawById: Record<string, RawRegistryMonitor> = {};

  for (const raw of raws) {
    const state = loadDisplay({
      displayId: raw.displayId,
      deviceId: raw.deviceId,
      active: raw.active,
      edid: raw.edid,
      overrideBlocks: raw.overrideBlocks,
      backup: raw.backup,
    });
    if (!state) continue;

    const loadedData = stateToData(state.overrideData, state.overrideProps);
    const hardwareId = raw.displayId.toUpperCase();
    loadedData.properties.deviceId = hardwareId;
    let factoryData = stateToData(state.resetData, state.resetProps);
    if (state.override) {
      const factoryState = loadDisplay({
        displayId: raw.displayId,
        deviceId: raw.deviceId,
        active: raw.active,
        edid: raw.edid,
        overrideBlocks: null,
        backup: null,
      });
      if (factoryState) factoryData = stateToData(factoryState.resetData, factoryState.resetProps);
    }
    factoryData.properties.deviceId = hardwareId;
    const props = loadedData.properties;
    const name = props.includeName && props.name ? props.name : '';
    const product = props.deviceId || state.deviceId;
    const label = name ? `${product} - ${name}` : product;
    const id = `${state.displayId}\\${state.deviceId}`;
    const monitor: Monitor = {
      id,
      label,
      model: product,
      active: state.active,
      hasOverride: state.override,
      overrideMode: state.override && mode ? mode : undefined,
      connection: 'Display',
      gpu: 'Display',
      catalog: standardCatalog(),
      ...loadedData,
      loaded: { ...loadedData },
      factory: { ...factoryData },
    };
    monitors.push(monitor);
    states[id] = state;
    rawById[id] = raw;
  }

  return { monitors, runtime: { states, raws: rawById } };
}

export function monitorsFromRaw(raws: RawRegistryMonitor[]): Monitor[] {
  return loadRealData(raws).monitors;
}
