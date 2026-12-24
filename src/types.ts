export type TimingMode =
  | 'manual'
  | 'lcd-standard'
  | 'lcd-native'
  | 'lcd-reduced'
  | 'crt-standard'
  | 'old-standard';

export interface TimingFields {
  hActive: number;
  vActive: number;
  interlaced: boolean;
  hFront: number;
  hSync: number;
  hBack: number;
  hBlank: number;
  hTotal: number;
  vFront: number;
  vSync: number;
  vBack: number;
  vBlank: number;
  vTotal: number;
  hPolarity: boolean;
  vPolarity: boolean;
  pClock: number;
  vRate: number;
  hRate: number;
  actualVRate: number;
  actualHRate: number;
  native?: boolean;
}

export interface DetailedResolution extends TimingFields {
  id: string;
  timing: TimingMode;
}

export interface StandardResolution {
  id: string;
  width: number;
  height: number;
  aspect: string;
  refreshRate: number;
}

export interface StandardModeGroup {
  width: number;
  height: number;
  aspect: string;
  timings: number[];
}

export type ExtensionKind = 'cea-861' | 'vtb-ext' | 'displayid' | 'default';

export interface DataBlock {
  id: string;
  type: string;
  label: string;
  summary: string;
}

export interface ExtensionBlock {
  id: string;
  kind: ExtensionKind;
  name: string;
  dataBlocks: DataBlock[];
  detailedResolutionCount?: number;
  raw?: number[];
}

export interface RangeLimits {
  vMin: number;
  vMax: number;
  hMin: number;
  hMax: number;
  maxPixelClock: number;
  include: boolean;
}

export interface DisplayProperties {
  deviceId: string;
  idSerial: string;
  name: string;
  includeName: boolean;
  serial: string;
  includeSerial: boolean;
  rangeLimits: RangeLimits;
}

export interface MonitorData {
  detailed: DetailedResolution[];
  standards: StandardResolution[];
  extensionBlocks: ExtensionBlock[];
  properties: DisplayProperties;
  established?: boolean[];
}

export interface Monitor extends MonitorData {
  id: string;
  label: string;
  model: string;
  active: boolean;
  hasOverride: boolean;
  overrideMode?: 'temporary' | 'permanent';
  connection: string;
  gpu: string;
  catalog: StandardModeGroup[];
  loaded: MonitorData;
  factory: MonitorData;
}

export interface DriverInfo {
  vendor: string;
  gpu: string;
  version: string;
}

export interface ClipboardData {
  sourceId: string;
  detailed: DetailedResolution[];
  standards: StandardResolution[];
  extensionBlocks: ExtensionBlock[];
  established?: boolean[];
  includes: {
    name: boolean;
    serial: boolean;
    rangeLimits: boolean;
  };
}
