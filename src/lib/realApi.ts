import { invoke } from '@tauri-apps/api/core';
import type { DriverInfo } from '../types';

export interface RealBackupNamed {
  include: boolean;
  value: string;
}

export interface RealBackupRange {
  include: boolean;
  vMin: number;
  vMax: number;
  hMin: number;
  hMax: number;
  maxPixelClock: number;
}

export interface RealBackup {
  oldName?: string;
  name?: RealBackupNamed;
  serial?: RealBackupNamed;
  range?: RealBackupRange;
  extensions?: number;
}

export interface RawRegistryMonitor {
  displayId: string;
  deviceId: string;
  deviceName: string;
  active: boolean;
  /** Original hardware EDID restored from CRU's hardware backup, if available. */
  hardwareEdid?: number[] | null;
  edid: number[] | null;
  overrideBlocks: number[][] | null;
  backup: RealBackup | null;
}

export interface RealSavePlanDto {
  displayId: string;
  deviceId: string;
  delete: boolean;
  blocks: number[][];
  backup: RealBackup | null;
  permanent?: boolean;
}

export const realApi = {
  isElevated: () => invoke<boolean>('real_is_elevated'),
  elevate: () => invoke<void>('real_elevate'),
  loadMonitors: () => invoke<RawRegistryMonitor[]>('real_load_monitors'),
  loadDriverInfo: () => invoke<DriverInfo>('real_driver_info'),
  applyPlan: (plan: RealSavePlanDto) => invoke<string>('real_apply_plan', { plan }),
  restartDriver: () => invoke<string>('real_restart_driver'),
  openFileDialog: () => invoke<string | null>('real_open_file_dialog'),
  saveFileDialog: (kind: string, defaultName: string) =>
    invoke<string | null>('real_save_file_dialog', { kind, defaultName }),
  readFile: (path: string) => invoke<number[]>('real_read_file', { path }),
  writeFile: (path: string, bytes: number[]) => invoke<void>('real_write_file', { path, bytes }),
};

export const appVersion = () => invoke<string>('real_version');
