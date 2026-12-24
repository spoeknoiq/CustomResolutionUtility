import type { Monitor, MonitorData } from '../types';
import { realApi, type RealSavePlanDto } from './realApi';
import {
  planSave,
  propertiesStateFrom,
  readLists,
  type DisplayState,
  type DraftEdits,
  type SavePlan,
} from './display';
import type { RealRuntime } from './realLoad';
import { fitData } from './slots';

function withLockedIdentity(monitor: Monitor, state: DisplayState): Monitor {
  const hardwareId = state.displayId.toUpperCase();
  if (monitor.properties.deviceId === hardwareId) return monitor;
  return { ...monitor, properties: { ...monitor.properties, deviceId: hardwareId } };
}

export function draftFromMonitor(state: DisplayState, monitor: Monitor): DraftEdits {
  const fitted = fitData(monitor);
  const props = propertiesStateFrom(
    monitor.properties,
    state.displayId,
    state.overrideProps.extRange,
    state.overrideProps.extensions,
  );
  return {
    detailed: fitted.detailed,
    standards: fitted.standards,
    established: monitor.established ?? readLists(state.overrideData).established,
    extensionBlocks: fitted.extensionBlocks,
    properties: props,
  };
}

function monitorDataOf(monitor: Monitor, fitted: ReturnType<typeof fitData>): MonitorData {
  return {
    detailed: fitted.detailed,
    standards: fitted.standards,
    ...(monitor.established ? { established: monitor.established } : {}),
    extensionBlocks: fitted.extensionBlocks,
    properties: monitor.properties,
  };
}

export interface RealApplyOutcome {
  monitors: Monitor[];
  runtime: RealRuntime;
  applied: number;
}

export async function applyRealChanges(
  draft: Monitor[],
  runtime: RealRuntime,
  deletedIds: ReadonlySet<string>,
  mode: 'temporary' | 'permanent',
): Promise<RealApplyOutcome> {
  interface Entry {
    monitor: Monitor;
    state: DisplayState;
    fitted: ReturnType<typeof fitData>;
    plan: SavePlan;
    deleted: boolean;
  }

  const entries: Entry[] = [];
  for (const rawMonitor of draft) {
    const state = runtime.states[rawMonitor.id];
    if (!state) continue;
    const monitor = withLockedIdentity(rawMonitor, state);
    const deleted = deletedIds.has(monitor.id);
    const fitted = fitData(monitor);
    const plan = planSave(state, deleted ? null : draftFromMonitor(state, monitor), deleted);
    entries.push({ monitor, state, fitted, plan, deleted });
  }

  const pending = entries.filter((entry) => entry.plan.changed);
  if (pending.length === 0) {
    const monitors = entries.map(({ monitor, state, fitted }) => {
      const hasOverride = state.override;
      return {
        ...monitor,
        ...monitorDataOf(monitor, fitted),
        hasOverride,
        overrideMode: hasOverride ? mode : undefined,
      };
    });
    return {
      monitors,
      runtime,
      applied: monitors.filter((m) => m.hasOverride).length,
    };
  }

  const permanent = mode === 'permanent';

  for (const entry of pending) {
    const { state, plan } = entry;
    const dto: RealSavePlanDto = {
      displayId: state.displayId,
      deviceId: state.deviceId,
      delete: plan.deleteOverride,
      blocks: plan.blocks ?? [],
      backup: plan.backup ?? null,
      permanent,
    };
    await realApi.applyPlan(dto);
  }

  const nextStates: Record<string, DisplayState> = { ...runtime.states };
  const monitors: Monitor[] = entries.map((entry) => {
    const { monitor, state, fitted, plan, deleted } = entry;
    const hasOverride = deleted || plan.deleteOverride ? false : plan.changed ? true : state.override;
    nextStates[monitor.id] = { ...state, override: hasOverride };
    const data = monitorDataOf(monitor, fitted);
    return {
      ...monitor,
      ...data,
      hasOverride,
      overrideMode: hasOverride ? mode : undefined,
    };
  });

  return {
    monitors,
    runtime: { states: nextStates, raws: runtime.raws },
    applied: monitors.filter((m) => m.hasOverride).length,
  };
}
